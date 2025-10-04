import axios from 'axios';
import chatHistoryManager from "./chatHistoryManager.js";
import { getUserSpecificValue } from "../../utils/global-context.js";
import handleGeminiQuery from "./gemini.js";

const invokeUrl = process.env.CUSTOM_OPENAI_BASE_URL + '/v1/chat/completions';
const headers = {
  "Authorization": "Bearer " + process.env.CUSTOM_OPENAI_API_KEY,
  "Content-Type": "application/json"
};

export async function invokeCustomOpenAI(inputText, imageB64, senderId, systemInstruction, tools = null) {
  const historyStart = Date.now();
  let base64Data = null;
  let mimeType = 'image/jpeg';
  try {
    let userContent = inputText || "";
    let isMultimodal = false;
    if (imageB64) {
      // Parse data URI to extract base64 and mimeType
      const match = imageB64.match(/^data:([^;]+);base64,(.*)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else {
        base64Data = imageB64; // Fallback if not data URI
      }
      const base64Length = Buffer.from(base64Data, 'base64').length; // Actual bytes
      const openaiLimit = 20 * 1024 * 1024; // 20MB
      if (base64Length > openaiLimit) {
        console.log(`[OpenAI Proxy] Image too large for OpenAI (${base64Length} bytes), using Gemini directly`);
        return await callGeminiVision(inputText || "Analyze this image:", base64Data, mimeType, senderId, systemInstruction);
      }
      userContent = [{ type: "text", text: inputText || "What is in this image?" }, { type: "image_url", image_url: { url: imageB64 } }];
      isMultimodal = true;
    }

    const userGender = getUserSpecificValue(senderId, "gender") || "male";
    const dynamicSystemInstruction = process.env.CUSTOM_OPENAI_SYSTEM_PROMPT ? `${process.env.CUSTOM_OPENAI_SYSTEM_PROMPT} ${userGender}` : (systemInstruction || userGender);

    console.log(`[OpenAI Proxy] Start: senderId=${senderId}, inputLength=${inputText?.length || 0}, multimodal=${isMultimodal}`);
    const chatHistories = chatHistoryManager.getHistory(senderId, dynamicSystemInstruction);
    const historyTime = Date.now() - historyStart;
    console.log(`[OpenAI Proxy] History loaded in ${historyTime}ms, messages=${chatHistories.length}`);

    const userMessage = { role: "user", content: isMultimodal ? userContent : userContent };
    chatHistoryManager.addMessage(senderId, { role: "user", parts: [{ text: inputText || "Describe image" }] }, dynamicSystemInstruction); // Store text-only for history consistency

    // Map history to OpenAI format (text-only for prior)
    let messages = chatHistories.slice(-6).map(msg => ({
      role: msg.role,
      content: msg.parts ? (msg.parts[0]?.text || "") : (msg.content || "")
    }));

    // Override last user message if multimodal
    if (isMultimodal) {
      messages[messages.length - 1].content = userContent;
    }

    const payloadStart = Date.now();
    const payload = {
      model: process.env.CUSTOM_OPENAI_MODEL || "gpt-3.5-turbo",
      messages: messages,
      max_tokens: 4096,
      temperature: 1.00,
      top_p: 1.00
    };
    if (tools) {
      payload.tools = tools;
      payload.tool_choice = "auto"; // Allow auto tool use
    }
    const payloadTime = Date.now() - payloadStart;
    console.log(`[OpenAI Proxy] Payload built in ${payloadTime}ms, totalTokensEstimate=${messages.reduce((sum, m) => sum + (m.content?.length || 0), 0)}`);

    const apiStart = Date.now();
    const response = await axios.post(invokeUrl, payload, { headers, timeout: 0 });
    const apiTime = Date.now() - apiStart;
    console.log(`[OpenAI Proxy] API call completed in ${apiTime}ms`);

    let apiResponse = response.data;
    if (tools && apiResponse.choices && apiResponse.choices[0] && apiResponse.choices[0].message) {
      const message = apiResponse.choices[0].message;
      if (message.tool_calls && message.tool_calls.length > 0) {
        const content = message.content || '';
        const toolCalls = message.tool_calls.map(tc => ({
          name: tc.function.name,
          args: JSON.parse(tc.function.arguments)
        }));
        chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: content }] }, dynamicSystemInstruction); // Store content only
        console.log(`[OpenAI Proxy] Tool calls detected: ${toolCalls.length}`);
        return { content, tool_calls: toolCalls };
      } else {
        const modelResponseText = message.content;
        chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: modelResponseText }] }, dynamicSystemInstruction);
        message.content = modelResponseText;
      }
    } else if (apiResponse.choices && apiResponse.choices[0] && apiResponse.choices[0].message && apiResponse.choices[0].message.content) {
      const modelResponseText = apiResponse.choices[0].message.content;
      chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: modelResponseText }] }, dynamicSystemInstruction);
      apiResponse.choices[0].message.content = modelResponseText;
    }

    console.log(`[OpenAI Proxy] End: responseLength=${apiResponse?.choices?.[0]?.message?.content?.length || 0}, totalTime=${Date.now() - historyStart}ms`);
    return apiResponse;
  } catch (error) {
    const totalErrorTime = Date.now() - historyStart;
    console.error(`[OpenAI Proxy] Error after ${totalErrorTime}ms:`, error.response?.data || error.message || error);
    // Fallback to Gemini with vision support if image present
    try {
      const toolPrompt = tools ? "\n\nYou have access to tools. If a tool is needed to answer, respond ONLY with valid JSON in this exact format: {\"tool_name\": \"exact_tool_name\", \"arguments\": {param1: value1, ...}}. Do not add explanations, markdown, or extra text. If no tool needed, respond normally." : '';
      if (base64Data) {
        console.log(`[OpenAI Proxy] Fallback to Gemini vision`);
        return await callGeminiVision((inputText || "Analyze this image:") + toolPrompt, base64Data, mimeType, senderId, systemInstruction);
      } else {
        const fallbackPrompt = (inputText || "What can you tell me?") + toolPrompt;
        const fallbackResponse = await handleGeminiQuery(fallbackPrompt, senderId, systemInstruction || process.env.SYSTEM_INSTRUCTIONS_GEMINI);
        console.log(`[OpenAI Proxy] Fallback Gemini success: ${fallbackResponse.responseText?.substring(0, 100)}...`);
        const geminiText = fallbackResponse.responseText;
        let fallbackData = { choices: [{ message: { content: geminiText } }] };
        if (tools) {
          try {
            // Try to parse as tool call JSON
            const jsonMatch = geminiText.match(/\{.*\}/s);
            if (jsonMatch) {
              const parsed = JSON.parse(jsonMatch[0]);
              if (parsed.tool_name) {
                fallbackData = {
                  content: '',
                  tool_calls: [{ name: parsed.tool_name, args: parsed.arguments || {} }]
                };
              }
            }
          } catch (parseErr) {
            console.log('[OpenAI Proxy] Gemini tool parse failed, treating as text');
          }
        }
        return fallbackData;
      }
    } catch (fallbackError) {
      console.error("Fallback to Gemini failed:", fallbackError);
      throw new Error(`Primary API failed: ${error.message}. Fallback also failed: ${fallbackError.message}`);
    }
  }
}

// Helper function for Gemini vision call
async function callGeminiVision(prompt, base64Data, mimeType, senderId, systemInstruction) {
  const userGender = getUserSpecificValue(senderId, "gender") || "male";
  const dynamicSystemInstruction = process.env.SYSTEM_INSTRUCTIONS_GEMINI ? `${process.env.SYSTEM_INSTRUCTIONS_GEMINI} ${userGender}` : userGender;

  const payload = {
    contents: [{
      parts: [
        { text: prompt },
        { inlineData: { mimeType, data: base64Data } }
      ]
    }],
    generationConfig: {
      maxOutputTokens: 2048,
      temperature: 1.0,
      topP: 1.0
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" }
    ]
  };

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const geminiHeaders = { "Content-Type": "application/json" };

  const response = await axios.post(geminiUrl, payload, { headers: geminiHeaders, timeout: 0 });

  if (response.data.candidates && response.data.candidates[0] && response.data.candidates[0].content && response.data.candidates[0].content.parts && response.data.candidates[0].content.parts[0].text) {
    const modelResponseText = response.data.candidates[0].content.parts[0].text;
    // Add to history (text-only)
    chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: modelResponseText }] }, dynamicSystemInstruction);
    return { choices: [{ message: { content: modelResponseText } }] };
  } else {
    throw new Error("Invalid Gemini response format");
  }
}