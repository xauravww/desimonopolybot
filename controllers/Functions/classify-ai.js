import { getGlobalValue, getUserSpecificValue } from "../utils/global-context.js";
import { gemini } from "./gemini/query_gemini-api.js";
import { client } from "../../client-init.js";
import { Api } from "telegram";
import sharp from 'sharp';
import { invokeCustomOpenAI } from "./gemini/openai-compatible.js";
import chatHistoryManager from "./gemini/chatHistoryManager.js";
import { tools, imageGenTool, downloadSongTool, getRandomGifTool, searchLyricsTool, getUserIdTool, analyzeImageTool, webSearchTool } from "../../tools/agent-tools.js";

/**
 * AI-based message classification function.
 * Sends the message to the AI with a classification system prompt.
 * Returns an object with endpoint flag, message, and download boolean.
 * 
 * @param {string} text - The user message text to classify.
 * @returns {Promise<{endpoint: string, message: string, download: boolean}>}
 */

const globalchat = {}

const toolWrappers = {
  image_gen: imageGenTool,
  download_song: downloadSongTool,
  get_random_gif: getRandomGifTool,
  search_lyrics: searchLyricsTool,
  get_user_id: (args, contextUserId) => ({ success: true, result: contextUserId.toString() }), // Special case, ignore args
  analyze_image: analyzeImageTool,
  web_search: webSearchTool
};

export async function enhancedClassifyAI(text, message, userId, chat, imageBase64 = null) {
  if (!text && !message && !imageBase64) return { endpoint: "/agent", response: "No input provided.", mediaFiles: [] };

  const personality = process.env.AI_PERSONALITY || "friendly";
  const userGender = getUserSpecificValue(userId, "gender") || "male";
  const conversationalPrompt = personality === "friendly" ?
    `You are a friendly, witty AI companion named Alex. Respond casually like a human friend—use emojis, short sentences, ask questions to engage. When using tools, explain results naturally (e.g., 'I found this song for you! 🎵'). Reference chat history for context.` :
    `You are a ${personality} AI assistant. Respond in a ${personality} tone, using appropriate language and style.`;
  const basePrompt = process.env.SYSTEM_INSTRUCTIONS_GEMINI;
  const dynamicSystemInstruction = basePrompt ? `${basePrompt} ${userGender}` : userGender;
  const agentSystem = `${dynamicSystemInstruction}\n\n${conversationalPrompt}\n\nYou are a helpful AI agent with access to tools. When you have executed tools, respond naturally based on the tool results in the conversation history. Strictly do not invoke the analyze_image tool unless the user has provided an image or explicitly requested image analysis. For text-only queries, do not use image analysis tools. Focus on answering the user's original question using the tool results. Invoke tools via function calls when they are needed to complete the request effectively.`;
  console.log('[DEBUG] Constructed agentSystem prompt:', agentSystem);

  let currentPrompt = text || "";
  let imageDataUri = null;
  let caption = text || message?.message || "";

  // Consolidated image download: only if image present and no base64 provided
  const hasImage = message && (message.photo || (message.media && message.media.document && message.media.document.mimeType && message.media.document.mimeType.startsWith('image/')));
  console.log('[DEBUG] Image present:', hasImage);
  console.log('Debug: hasImage check:', hasImage, 'message.photo:', !!message?.photo, 'message.media:', !!message?.media);
  if (imageBase64) {
     imageDataUri = imageBase64;
   } else if (hasImage) {
    try {
      // Send typing before download for vision
      await client.invoke(new Api.messages.SetTyping({
        peer: chat,
        action: new Api.SendMessageTypingAction()
      }));
      let buffer = await client.downloadMedia(message);
      // Resize image to reduce payload size
      buffer = await sharp(buffer)
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 }) // Convert to JPEG for smaller size if needed
        .toBuffer();
      let mimeType = 'image/jpeg';
      if (message.media?.document?.mimeType && !message.photo) {
        mimeType = message.media.document.mimeType;
      }
      const base64String = buffer.toString('base64');
      imageDataUri = `data:${mimeType};base64,${base64String}`;
      // Only force image analysis prompt if there's no meaningful text that might require tools
      // Allow AI to decide between tool use and image analysis when both are present
      if (!text || text.trim().length < 10) {
        currentPrompt = caption ? `Look at this image and chat about it naturally, considering: ${caption}` : 'Look at this image and chat about it naturally.';
      }
      // If there's substantial text, keep it as-is and let AI decide whether to use tools or analyze image
    } catch (err) {
      console.error('Error downloading image in enhancedClassifyAI:', err);
      // Fallback to text-only if download fails
    }
  }

  console.log('Debug: enhancedClassifyAI preparing AI call, isVision:', !!imageDataUri, 'prompt length:', currentPrompt.length);

  let finalText = '';
  let mediaFiles = [];
  let iteration = 0;
  let hasMoreTools = true;
  let toolsUsed = false;
  let allToolResults = [];

  while (hasMoreTools && iteration < 3) {
    const aiResp = await invokeCustomOpenAI(currentPrompt, imageDataUri, userId, agentSystem, tools);

    if (aiResp.tool_calls && aiResp.tool_calls.length > 0) {
      toolsUsed = true;
      console.log('[DEBUG] Tools were executed:', true);
      // Handle tool calls
      const toolResults = [];
      console.log(`[enhancedClassifyAI] Tool calls in iteration ${iteration}:`, aiResp.tool_calls.map(tc => ({name: tc.name, args: tc.args})));
      for (let idx = 0; idx < aiResp.tool_calls.length; idx++) {
        const tc = aiResp.tool_calls[idx];
        let result;
        try {
          if (tc.name === 'get_user_id') {
            result = { success: true, result: userId.toString() };
          } else {
            const wrapper = toolWrappers[tc.name];
            if (wrapper) {
              result = await wrapper(tc.args);
            } else {
              result = { success: false, result: `Unknown tool: ${tc.name}` };
            }
            // Handle empty results
            if (result.success && result.result && (typeof result.result === 'string' ? !result.result.trim() : !Object.keys(result.result).length)) {
              result.result = 'No results found.';
            }
          }
        } catch (toolError) {
          console.error(`[enhancedClassifyAI] Error in tool ${tc.name}:`, toolError);
          result = { success: false, result: `Tool ${tc.name} failed: ${toolError.message}` };
        }
        result.toolName = tc.name;
        allToolResults.push(result);
        console.log(`[enhancedClassifyAI] Tool ${tc.name} result:`, result);
        toolResults.push({
          tool_call_id: `call_${iteration}_${idx}`,
          content: JSON.stringify(result)
        });

        if (result.success && result.result && typeof result.result === 'object' && result.result.filePath) {
          mediaFiles.push(result.result.filePath);
        }
      }

      // Append to history approximately
      chatHistoryManager.addMessage(userId, { role: "assistant", parts: [{ text: aiResp.content || '' }] }, agentSystem);
      for (let i = 0; i < toolResults.length; i++) {
        const tr = toolResults[i];
        const tc = aiResp.tool_calls[i];
        const result = JSON.parse(tr.content);
        let resultText;
        if (result.success) {
          if (tc.name === 'web_search') {
            resultText = `Web search results for "${result.result.query}": ${result.result.summary}${result.result.url ? ` (Source: ${result.result.url})` : ''}`;
          } else if (tc.name === 'analyze_image') {
            resultText = `Image analysis: ${result.result.description}`;
          } else if (tc.name === 'search_lyrics') {
            resultText = `Lyrics for "${result.result.song}" by ${result.result.artist}: ${result.result.lyrics}`;
          } else if (tc.name === 'get_user_id') {
            resultText = `User ID: ${result.result}`;
          } else if (tc.name === 'image_gen') {
            resultText = result.result.description;
          } else if (tc.name === 'download_song') {
            resultText = result.result.description;
          } else if (tc.name === 'get_random_gif') {
            resultText = result.result.description;
          } else {
            resultText = `Tool result: ${JSON.stringify(result.result)}`;
          }
        } else {
          resultText = `Tool error: ${result.result}`;
        }
        chatHistoryManager.addMessage(userId, { role: "assistant", parts: [{ text: resultText }] }, agentSystem);
      }

      iteration++;
      currentPrompt = ''; // Continue conversation without new input
      imageDataUri = null; // Vision only for first iteration
    } else {
      // No more tools, finalize
      if (toolsUsed) {
        console.log('[DEBUG] Accumulated tool results before final response:', allToolResults);
        // Construct final prompt with tool results
        let toolResultsSummary = '';
        for (const res of allToolResults) {
          if (res.success) {
            if (res.toolName === 'web_search') {
              toolResultsSummary += `Web search results for "${res.result.query}": ${res.result.summary}${res.result.url ? ` (Source: ${res.result.url})` : ''}\n`;
            } else if (res.toolName === 'analyze_image') {
              toolResultsSummary += `Image analysis: ${res.result.description}\n`;
            } else if (res.toolName === 'search_lyrics') {
              toolResultsSummary += `Lyrics for "${res.result.song}" by ${res.result.artist}: ${res.result.lyrics}\n`;
            } else if (res.toolName === 'get_user_id') {
              toolResultsSummary += `User ID: ${res.result}\n`;
            } else if (res.toolName === 'image_gen') {
              toolResultsSummary += `${res.result.description}\n`;
            } else if (res.toolName === 'download_song') {
              toolResultsSummary += `${res.result.description}\n`;
            } else if (res.toolName === 'get_random_gif') {
              toolResultsSummary += `${res.result.description}\n`;
            } else {
              toolResultsSummary += `Tool result: ${JSON.stringify(res.result)}\n`;
            }
          } else {
            toolResultsSummary += `Tool error: ${res.result}\n`;
          }
        }
        const finalPrompt = `Based on the following tool results:\n${toolResultsSummary}\nRespond to the user's query: "${caption}". Do not perform or mention image analysis unless an image was provided.`;
        console.log('[DEBUG] Final prompt used for AI call:', finalPrompt);
        const finalAiResp = await invokeCustomOpenAI(finalPrompt, null, userId, agentSystem, []);
        finalText = finalAiResp.content || (finalAiResp.choices && finalAiResp.choices[0]?.message?.content) || 'Unable to process the request.';
        console.log('[DEBUG] AI response content:', finalText);
      } else {
        finalText = aiResp.content || (aiResp.choices && aiResp.choices[0]?.message?.content) || 'Unable to process the request.';
        console.log('[DEBUG] AI response content:', finalText);
      }
      console.log(`[enhancedClassifyAI] No more tools in iteration ${iteration}, finalText:`, finalText.substring(0, 100) + '...');
      hasMoreTools = false;
    }
  }


  // Encourage follow-up if appropriate
  if (finalText && !finalText.includes('?') && !finalText.endsWith('!')) {
    finalText += ' What do you think?';
  }

  if (!finalText) {
    finalText = 'Processing complete. Anything else?';
  }

  chatHistoryManager.addMessage(userId, { role: "assistant", parts: [{ text: finalText }] }, agentSystem);

  console.log('Debug: enhancedClassifyAI final response:', finalText.substring(0, 100) + '...');

  return { endpoint: "/agent", response: finalText, mediaFiles };
}
