import axios from 'axios';
import chatHistoryManager from "./chatHistoryManager.js";
import { getUserSpecificValue } from "../../utils/global-context.js";
import handleGeminiQuery from "./gemini.js";

const invokeUrl = process.env.CUSTOM_OPENAI_BASE_URL + '/v1/chat/completions';
const headers = {
  "Authorization": "Bearer " + process.env.CUSTOM_OPENAI_API_KEY,
  "Content-Type": "application/json"
};

export async function invokeCustomOpenAI(inputText, imageB64, senderId, systemInstruction) {
  const historyStart = Date.now();
  try {
    let userContent = inputText || "";
    let isMultimodal = false;
    if (imageB64) {
      if (imageB64.length > 180000) {
        throw new Error("To upload larger images, use a different method");
      }
      userContent = [{ type: "text", text: inputText || "What is in this image?" }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imageB64}` } }];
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
      max_tokens: 512,
      temperature: 1.00,
      top_p: 1.00
    };
    const payloadTime = Date.now() - payloadStart;
    console.log(`[OpenAI Proxy] Payload built in ${payloadTime}ms, totalTokensEstimate=${messages.reduce((sum, m) => sum + (m.content?.length || 0), 0)}`);

    const apiStart = Date.now();
    const response = await axios.post(invokeUrl, payload, { headers, timeout: 10000 });
    const apiTime = Date.now() - apiStart;
    console.log(`[OpenAI Proxy] API call completed in ${apiTime}ms`);

    if (response.data.choices && response.data.choices[0] && response.data.choices[0].message && response.data.choices[0].message.content) {
      const modelResponseText = response.data.choices[0].message.content;
      chatHistoryManager.addMessage(senderId, { role: "assistant", parts: [{ text: modelResponseText }] }, dynamicSystemInstruction);
      response.data.choices[0].message.content = modelResponseText; // Ensure plain text
    }

    console.log(`[OpenAI Proxy] End: responseLength=${response.data?.choices?.[0]?.message?.content?.length || 0}, totalTime=${Date.now() - historyStart}ms`);
    return response.data;
  } catch (error) {
    const totalErrorTime = Date.now() - historyStart;
    console.error(`[OpenAI Proxy] Error after ${totalErrorTime}ms:`, error.response?.data || error.message || error);
    // Fallback to Gemini
    try {
      const fallbackResponse = await handleGeminiQuery(inputText || "Describe image", senderId, systemInstruction || process.env.SYSTEM_INSTRUCTIONS_GEMINI);
      console.log(`[OpenAI Proxy] Fallback Gemini success: ${fallbackResponse.responseText?.substring(0, 100)}...`);
      return { choices: [{ message: { content: fallbackResponse.responseText } }] };
    } catch (fallbackError) {
      console.error("Fallback to Gemini failed:", fallbackError);
      throw new Error(`Primary API failed: ${error.message}. Fallback also failed: ${fallbackError.message}`);
    }
  }
}