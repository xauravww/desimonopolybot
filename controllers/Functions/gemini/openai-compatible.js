import axios from 'axios';
import chatHistoryManager from "./chatHistoryManager.js";
import { getUserSpecificValue } from "../../utils/global-context.js";
import handleGeminiQuery from "./gemini.js";

// Helper function to detect and fix content duplication
function detectAndFixDuplication(content) {
  if (!content || content.length < 50) {
    console.log(`[DEDUP] Content too short (${content?.length || 0} chars), skipping duplication check`);
    return content;
  }
  
  // Emergency check for massive duplication (like the 12KB issue)
  if (content.length > 5000) {
    console.log(`[DEDUP] EMERGENCY: Response extremely long (${content.length} chars), likely corrupted`);
    console.log(`[DEDUP] EMERGENCY SAMPLE: "${content.substring(0, 100)}..."`);
    // Take only first 200 characters as emergency measure
    const truncated = content.substring(0, 200).trim() + "...";
    console.log(`[DEDUP] EMERGENCY RESULT: "${truncated}"`);
    return truncated;
  }
  
  // Check for exact phrase repetition
  const phrases = content.split(/[.!?]\s+/).filter(p => p.trim().length > 0);
  if (phrases.length > 2) {
    const uniquePhrases = [...new Set(phrases)];
    if (uniquePhrases.length < phrases.length / 2) {
      console.log(`[DEDUP] CRITICAL: Detected massive phrase duplication! Original: ${phrases.length}, Unique: ${uniquePhrases.length}`);
      console.log(`[DEDUP] Sample duplicated phrase: "${phrases[0]}"`);
      const result = (uniquePhrases[0] || content.substring(0, 100)).trim();
      console.log(`[DEDUP] PHRASE DEDUP RESULT: "${result}"`);
      // Return only the first unique occurrence
      return result;
    }
  }
  
  // Check for character-level repetition patterns (the "arre chhod maa baat kar 😜" issue)
  const contentLength = content.length;
  for (let segmentSize = 10; segmentSize <= Math.min(100, contentLength / 4); segmentSize++) {
    const firstSegment = content.substring(0, segmentSize);
    const repetitions = (content.match(new RegExp(escapeRegex(firstSegment), 'g')) || []).length;
    
    if (repetitions > 3) {
      console.log(`[DEDUP] CRITICAL: Detected character-level duplication! Segment "${firstSegment}" repeated ${repetitions} times`);
      const result = firstSegment.trim();
      console.log(`[DEDUP] CHAR DEDUP RESULT: "${result}"`);
      return result;
    }
  }
  
  // Check for suspicious patterns that indicate API corruption
  const suspiciousPatterns = [
    /(.{10,}?)\1{3,}/g, // Any 10+ char sequence repeated 3+ times
    /[^\x00-\x7F]{20,}/g, // Long sequences of non-ASCII characters
    /(😜|λ|就会).{0,50}\1/g // Specific characters from the corruption case
  ];
  
  for (const pattern of suspiciousPatterns) {
    if (pattern.test(content)) {
      console.log(`[DEDUP] CRITICAL: Detected suspicious pattern indicating API corruption`);
      // Extract the first clean part before corruption
      const cleanPart = content.split(pattern)[0];
      const result = cleanPart.length > 20 ? cleanPart.trim() : "I apologize, but there was an issue with my response. Please try again.";
      console.log(`[DEDUP] PATTERN CORRUPTION RESULT: "${result}"`);
      return result;
    }
  }
  
  console.log(`[DEDUP] No duplication detected, content unchanged`);
  return content;
}

// Helper function to escape regex special characters
function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Helper function to clean response content and remove reasoning artifacts
function cleanResponseContent(content) {
  if (!content) {
    console.log(`[CLEAN] Empty content provided`);
    return "";
  }
  
  console.log(`[CLEAN] Starting basic cleaning on: "${content}"`);
  let cleaned = content;
  
  // Aggressive reasoning artifact removal
  cleaned = cleaned.replace(/## Final Answer[\s\S]*$/i, '');
  cleaned = cleaned.replace(/\\boxed\{([^}]+)\}/g, '$1');
  cleaned = cleaned.replace(/First,.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/Let me.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I need to.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I should.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I'll.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/## .*$/gm, '');
  cleaned = cleaned.replace(/### .*$/gm, '');
  cleaned = cleaned.replace(/\*\*.*?\*\*/g, '');
  cleaned = cleaned.replace(/A:\s*/g, '');
  cleaned = cleaned.replace(/Answer:\s*/g, '');
  cleaned = cleaned.replace(/Response:\s*/g, '');
  
  // Remove reasoning patterns but preserve numbered lists
  cleaned = cleaned.replace(/Step \d+:.*?(?=\n|$)/g, '');
  // Don't remove numbered lists like "1. **Page Title/Topic**:" - these are part of structured responses
  cleaned = cleaned.replace(/Therefore,.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/In conclusion,.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/To summarize,.*?(?=\n|$)/g, '');
  
  // Clean up whitespace and formatting
  cleaned = cleaned.replace(/\n+/g, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ');
  cleaned = cleaned.trim();
  
  // Remove non-printable and problematic characters but keep emojis
  cleaned = cleaned.replace(/[^\x20-\x7E\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '');
  
  console.log(`[CLEAN] Basic cleaning result: "${cleaned}"`);
  return cleaned;
}

// Helper function to truncate response intelligently
function truncateResponse(content, maxLength) {
  if (content.length <= maxLength) return content;
  
  // Try to truncate at sentence boundary
  const sentences = content.split(/[.!?]/);
  let truncated = "";
  
  for (const sentence of sentences) {
    if ((truncated + sentence).length > maxLength - 10) break;
    truncated += sentence + ".";
  }
  
  // If no complete sentences fit, truncate at word boundary
  if (truncated.length < 50) {
    const words = content.split(' ');
    truncated = "";
    for (const word of words) {
      if ((truncated + word).length > maxLength - 10) break;
      truncated += word + " ";
    }
    truncated = truncated.trim() + "...";
  }
  
  return truncated.trim();
}

// Additional function to strip reasoning content when reasoning mode is enabled
function stripReasoningContent(content) {
  if (!content) {
    console.log(`[REASONING] Empty content provided for reasoning stripping`);
    return "";
  }
  
  console.log(`[REASONING] Starting reasoning extraction from: "${content}"`);
  
  // First check if this looks like reasoning content at all
  const reasoningIndicators = [
    /## Final Answer/i,
    /Step \d+:/,
    /First,.*Second,.*Third/i,
    /Let me think/i,
    /I need to/i,
    /Therefore,/i,
    /In conclusion,/i,
    /To solve this/i
  ];
  
  const hasReasoningIndicators = reasoningIndicators.some(pattern => pattern.test(content));
  
  if (!hasReasoningIndicators) {
    console.log(`[REASONING] No reasoning indicators found, returning original content: "${content}"`);
    return content;
  }
  
  console.log(`[REASONING] Reasoning indicators detected, proceeding with extraction...`);
  
  // Extract only the final answer/response, ignore all reasoning
  const finalAnswerPatterns = [
    /## Final Answer\s*:?\s*(.*?)(?:\n|$)/i,
    /Final Answer\s*:?\s*(.*?)(?:\n|$)/i,
    /Answer\s*:?\s*(.*?)(?:\n|$)/i,
    /Response\s*:?\s*(.*?)(?:\n|$)/i
  ];
  
  console.log(`[REASONING] Checking for final answer patterns...`);
  for (let i = 0; i < finalAnswerPatterns.length; i++) {
    const pattern = finalAnswerPatterns[i];
    const match = content.match(pattern);
    if (match && match[1] && match[1].trim()) {
      console.log(`[REASONING] Found final answer pattern ${i + 1}: "${match[1].trim()}"`);
      return match[1].trim();
    }
  }
  
  console.log(`[REASONING] No final answer pattern found, looking for last meaningful content...`);
  
  // Split by lines first, then by sentences
  const lines = content.split('\n').filter(line => line.trim().length > 0);
  
  // Look for the last line that doesn't start with reasoning words
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line && 
        !line.match(/^(Step \d+|First,|Second,|Third,|Let me|I need to|I should|I'll|Therefore,|Thus,|So,|In conclusion,|To summarize)/i)) {
      console.log(`[REASONING] Selected non-reasoning line: "${line}"`);
      return line;
    }
  }
  
  console.log(`[REASONING] No suitable content found, returning original: "${content}"`);
  return content;
}

const invokeUrl = process.env.CUSTOM_OPENAI_BASE_URL + '/v1/chat/completions';
const headers = {
  "Authorization": "Bearer " + process.env.CUSTOM_OPENAI_API_KEY,
  "Content-Type": "application/json"
};

export async function invokeCustomOpenAI(inputText, imageB64, senderId, systemInstruction, tools = null, reasoning = null) {
  const historyStart = Date.now();
  let base64Data = null;
  let mimeType = 'image/jpeg';
  const isBackground = senderId === null || senderId === undefined;
  
  try {
    // Validate and sanitize input
    const sanitizedInput = (inputText || "").trim();
    if (!sanitizedInput && !imageB64) {
      throw new Error("No input provided");
    }

    let userContent = sanitizedInput;
    let isMultimodal = false;
    
    // Handle image input
    if (imageB64) {
      const match = imageB64.match(/^data:([^;]+);base64,(.*)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else {
        base64Data = imageB64;
      }
      
      const base64Length = Buffer.from(base64Data, 'base64').length;
      const openaiLimit = 20 * 1024 * 1024; // 20MB
      
      if (base64Length > openaiLimit) {
        console.log(`[OpenAI Proxy] Image too large for OpenAI (${base64Length} bytes), using Gemini directly`);
        return await callGeminiVision(sanitizedInput || "Analyze this image:", base64Data, mimeType, senderId, systemInstruction);
      }
      
      userContent = [
        { type: "text", text: sanitizedInput || "What is in this image?" },
        { type: "image_url", image_url: { url: imageB64 } }
      ];
      isMultimodal = true;
    }

    // Use ONLY the environment variable system prompt, don't append or mix with others
    const dynamicSystemInstruction = process.env.CUSTOM_OPENAI_SYSTEM_PROMPT || "You are a helpful AI assistant.";

    // Reasoning config from parameter (simulated via prompt modification)
    let thinkingPrompt = '';
    if (reasoning) {
      if (reasoning.enabled) {
        thinkingPrompt = ' Think step by step before giving your final response.';
      } else if (reasoning.effort) {
        switch (reasoning.effort) {
          case 'low':
            thinkingPrompt = ' Think briefly before responding.';
            break;
          case 'medium':
            thinkingPrompt = ' Think step by step before responding.';
            break;
          case 'high':
            thinkingPrompt = ' Think step by step in detail, explaining your full reasoning process before responding.';
            break;
          default:
            thinkingPrompt = ' Think step by step before responding.';
        }
      } else if (reasoning.max_tokens) {
        thinkingPrompt = ` Think step by step, keeping your reasoning concise (under ~${reasoning.max_tokens} tokens) before responding.`;
      }
    }

    console.log(`[OpenAI Proxy] Start: senderId=${senderId}, inputLength=${sanitizedInput.length}, multimodal=${isMultimodal}, background=${isBackground}`);
    
    // For background tasks, skip history management
    let chatHistories = [];
    if (!isBackground) {
      // Clean any corrupted history before proceeding
      chatHistoryManager.cleanCorruptedHistory(senderId);
      
      // Get chat history BEFORE adding the new user message
      chatHistories = chatHistoryManager.getHistory(senderId, dynamicSystemInstruction);
      const historyTime = Date.now() - historyStart;
      console.log(`[OpenAI Proxy] History loaded in ${historyTime}ms, messages=${chatHistories.length}`);
    }

    // Create clean message format for OpenAI API
    const messages = [];
    
    // Add system message
    if (!isBackground && chatHistories.length > 0 && chatHistories[0].role === "system") {
      messages.push({
        role: "system",
        content: chatHistories[0].content || dynamicSystemInstruction
      });
    } else {
      messages.push({
        role: "system",
        content: dynamicSystemInstruction
      });
    }

    // Append thinking prompt to system message if reasoning enabled
    if (thinkingPrompt) {
      const systemMsg = messages.find(m => m.role === 'system');
      if (systemMsg) {
        systemMsg.content += thinkingPrompt;
        console.log(`[OpenAI Proxy] Added thinking prompt: "${thinkingPrompt}"`);
      }
    }

    // Add conversation history (skip system message, limit to last 10 exchanges) - only for non-background
    if (!isBackground) {
      const conversationHistory = chatHistories.slice(1).slice(-20); // Last 20 messages (10 exchanges)

      for (const msg of conversationHistory) {
        const cleanContent = msg.content || (msg.parts?.[0]?.text || "");
        if (cleanContent.trim()) {
          messages.push({
            role: msg.role,
            content: cleanContent.trim()
          });
        }
      }
    }

    // Add current user message
    messages.push({
      role: "user",
      content: userContent
    });

    // Store the user message in history (text-only for consistency) - only for non-background
    if (!isBackground) {
      const userMessageForHistory = {
        role: "user",
        content: sanitizedInput || "Describe image",
        parts: [{ text: sanitizedInput || "Describe image" }]
      };
      chatHistoryManager.addMessage(senderId, userMessageForHistory, dynamicSystemInstruction);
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
    console.log(`[OpenAI Proxy] Reasoning configuration:`, reasoning || 'disabled');

    const apiStart = Date.now();
    const response = await axios.post(invokeUrl, payload, { headers, timeout: 0 });
    const apiTime = Date.now() - apiStart;
    console.log(`[OpenAI Proxy] API call completed in ${apiTime}ms`);

    let apiResponse = response.data;
    
    // Log full API response structure for debugging reasoning mode
    console.log(`[OpenAI Proxy] Full API response structure:`, JSON.stringify(apiResponse, null, 2));
    
    // Validate API response structure
    if (!apiResponse?.choices?.[0]?.message) {
      throw new Error("Invalid API response structure");
    }

    const message = apiResponse.choices[0].message;
    
    // Check if reasoning content is present in the response
    if (message.reasoning_content) {
      console.log(`[OpenAI Proxy] Reasoning content detected (${message.reasoning_content.length} chars):`, message.reasoning_content);
    }
    
    // Handle tool calls
    if (tools && message.tool_calls?.length > 0) {
      const content = message.content || '';
      const toolCalls = message.tool_calls.map(tc => ({
        name: tc.function.name,
        args: JSON.parse(tc.function.arguments)
      }));
      
      // Store assistant response in history - only for non-background
      if (!isBackground) {
        const assistantMessage = {
          role: "assistant",
          content: content,
          parts: [{ text: content }]
        };
        chatHistoryManager.addMessage(senderId, assistantMessage, dynamicSystemInstruction);
      }
      
      console.log(`[OpenAI Proxy] Tool calls detected: ${toolCalls.length}`);
      return { content, tool_calls: toolCalls };
    }
    
    // Handle regular text response
    if (message.content) {
      let rawContent = message.content;
      console.log(`[OpenAI Proxy] ===== RESPONSE PROCESSING PIPELINE =====`);
      console.log(`[OpenAI Proxy] 1. RAW API RESPONSE (${rawContent.length} chars):`);
      console.log(`[OpenAI Proxy] RAW CONTENT: "${rawContent}"`);
      
      let finalContent = rawContent;
      
      if (!isBackground) {
        // Detect and handle API-level duplication
        let afterDuplicationCheck = detectAndFixDuplication(rawContent);
        console.log(`[OpenAI Proxy] 2. AFTER DUPLICATION CHECK (${afterDuplicationCheck.length} chars):`);
        console.log(`[OpenAI Proxy] DEDUP CONTENT: "${afterDuplicationCheck}"`);
        
        // Aggressively clean reasoning artifacts and formatting (reasoning enabled but content stripped)
        let afterBasicCleaning = cleanResponseContent(afterDuplicationCheck);
        console.log(`[OpenAI Proxy] 3. AFTER BASIC CLEANING (${afterBasicCleaning.length} chars):`);
        console.log(`[OpenAI Proxy] CLEANED CONTENT: "${afterBasicCleaning}"`);
        
        // Conditional reasoning stripping based on config
        finalContent = reasoning && reasoning.exclude ? stripReasoningContent(afterBasicCleaning) : afterBasicCleaning;
        console.log(`[OpenAI Proxy] 4. AFTER REASONING HANDLING (${finalContent.length} chars):`);
        console.log(`[OpenAI Proxy] FINAL EXTRACTED: "${finalContent}"`);
        
        // Validate final content
        if (!finalContent || finalContent.trim().length === 0) {
          console.log(`[OpenAI Proxy] 5. CONTENT VALIDATION: Empty content detected, using fallback`);
          finalContent = "I apologize, but I couldn't generate a proper response. Please try again.";
        } else {
          console.log(`[OpenAI Proxy] 5. CONTENT VALIDATION: Content is valid`);
        }
        
        // Enforce length limits
        if (finalContent.length > 500) {
          console.log(`[OpenAI Proxy] 6. LENGTH CHECK: Response too long (${finalContent.length} chars), truncating...`);
          finalContent = truncateResponse(finalContent, 450);
          console.log(`[OpenAI Proxy] TRUNCATED TO: "${finalContent}"`);
        } else {
          console.log(`[OpenAI Proxy] 6. LENGTH CHECK: Response within limits (${finalContent.length} chars)`);
        }
        
        // Store response in history
        const assistantMessage = {
          role: "assistant",
          content: finalContent,
          parts: [{ text: finalContent }]
        };
        chatHistoryManager.addMessage(senderId, assistantMessage, dynamicSystemInstruction);
      } else {
        console.log(`[OpenAI Proxy] Background mode: Skipping processing, using raw content (${rawContent.length} chars)`);
      }

      // Update API response with content
      apiResponse.choices[0].message = {
        role: "assistant",
        content: finalContent
      };
    }

    console.log(`[OpenAI Proxy] ===== FINAL RESULT =====`);
    console.log(`[OpenAI Proxy] End: responseLength=${apiResponse?.choices?.[0]?.message?.content?.length || 0}, totalTime=${Date.now() - historyStart}ms`);
    console.log(`[OpenAI Proxy] FINAL RESPONSE TO USER: "${apiResponse?.choices?.[0]?.message?.content}"`);
    console.log(`[OpenAI Proxy] ===========================`);
    return apiResponse;
  } catch (error) {
    const totalErrorTime = Date.now() - historyStart;
    console.error(`[OpenAI Proxy] Error after ${totalErrorTime}ms:`, error.response?.data || error.message || error);
    
    // Clear potentially corrupted history on repeated failures - only for non-background
    if (!isBackground && (error.message?.includes('duplication') || error.message?.includes('corrupted'))) {
      console.log(`[OpenAI Proxy] Clearing potentially corrupted history for ${senderId}`);
      chatHistoryManager.clearHistory(senderId);
    }
    
    // Fallback to Gemini with proper error handling
    try {
      const toolPrompt = tools ? "\n\nYou have access to tools. If a tool is needed to answer, respond ONLY with valid JSON in this exact format: {\"tool_name\": \"exact_tool_name\", \"arguments\": {param1: value1, ...}}. Do not add explanations, markdown, or extra text. If no tool needed, respond normally." : '';
      
      if (base64Data) {
        console.log(`[OpenAI Proxy] Fallback to Gemini vision`);
        return await callGeminiVision((inputText || "Analyze this image:") + toolPrompt, base64Data, mimeType, senderId, systemInstruction);
      } else {
        const fallbackPrompt = (inputText || "What can you tell me?") + toolPrompt;
        const fallbackSystemPrompt = process.env.CUSTOM_OPENAI_SYSTEM_PROMPT || process.env.SYSTEM_INSTRUCTIONS_GEMINI || "You are a helpful AI assistant.";
        const fallbackResponse = await handleGeminiQuery(fallbackPrompt, senderId, fallbackSystemPrompt);
        
        if (!fallbackResponse?.responseText) {
          throw new Error("Gemini fallback returned empty response");
        }
        
        console.log(`[OpenAI Proxy] Fallback Gemini success: ${fallbackResponse.responseText.substring(0, 100)}...`);
        
        let geminiText = cleanResponseContent(fallbackResponse.responseText);

        let fallbackData = { choices: [{ message: { content: geminiText } }] };

        if (tools) {
          try {
            const jsonMatch = translatedGeminiText.match(/\{.*\}/s);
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
      
      // Return a safe error response instead of throwing
      const errorMessage = "I apologize, but I'm experiencing technical difficulties. Please try again in a moment.";

      return {
        choices: [{
          message: {
            content: errorMessage
          }
        }]
      };
    }
  }
}

// Helper function for Gemini vision call
async function callGeminiVision(prompt, base64Data, mimeType, senderId, systemInstruction) {
  // Use the OpenAI system prompt for consistency, or fallback to Gemini's
  const dynamicSystemInstruction = process.env.CUSTOM_OPENAI_SYSTEM_PROMPT || process.env.SYSTEM_INSTRUCTIONS_GEMINI || "You are a helpful AI assistant.";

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

    // Add to history
    chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: modelResponseText }] }, dynamicSystemInstruction);
    return { choices: [{ message: { content: modelResponseText } }] };
  } else {
    throw new Error("Invalid Gemini response format");
  }
}