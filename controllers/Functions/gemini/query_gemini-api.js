import { client } from "../../../client-init.js";
import { Api } from "telegram";
import handleGeminiQuery from "./gemini.js";
import { invokeNvidiaApi } from "./nvidia.js";
import { invokeCustomOpenAI } from "./openai-compatible.js";
import { replyWithAudio } from "../miscellaneous.js";
import axios from "axios";
import { queueRequest } from "../../msgs.js";
import { getGlobalValue, getUserSpecificValue } from "../../utils/global-context.js";
import showdown from "showdown";
const converter = new showdown.Converter()
import chatHistoryManager from "./chatHistoryManager.js";
const globalchat = {}
export async function gemini(chat, msgId, messageText, senderId, isSlashEndpoint = false) {
  // Remove the query prefix
  const newString = messageText.replace("ask ", "");
  const voiceToggle = getGlobalValue("voice_toggle");
  const loadingtext = voiceToggle
    ? "🙊Speaking •၊၊||၊|။||||။၊|။• Hold On.."
    : "✎Typing •၊၊||၊|။||||။၊|။•";
  let msgToBeEditedId;
  try {
    console.log('Debug: chat type/value:', typeof chat, chat, 'msgId type/value:', typeof msgId, msgId, 'voiceToggle:', voiceToggle);
    // If chat or msgId is null or invalid, skip sending loading message to avoid errors
    let msgToBeEdited;
    if (chat && msgId && chat !== null && msgId !== null) {  // Ensure non-null
      try {
        msgToBeEdited = await client.sendMessage(chat, {
          message: loadingtext,
          replyTo: msgId,
        });
        msgToBeEditedId = msgToBeEdited.id;
        console.log('Debug: Loading message sent, id:', msgToBeEditedId);
      } catch (sendErr) {
        console.error('Debug: Failed to send loading message:', sendErr);
        msgToBeEditedId = null;
      }
    } else {
      msgToBeEditedId = null;
      console.log('Debug: No loading message sent (null chat/msgId), msgToBeEditedId null');
    }

    // Check model mode
    const modelMode = getGlobalValue("model_mode") || "gemini-flash";

    if (modelMode === "gemini-flash" || modelMode === "gemini-pro") {
      // Define the filter text
      const filterText = process.env.SYSTEM_INSTRUCTIONS_GEMINI;
      const userGender = getUserSpecificValue(senderId, "gender") || "male";
      const dynamicSystemInstruction = filterText ? `${filterText} ${userGender}` : userGender;

      // Add user message to chat history for context
      chatHistoryManager.addMessage(senderId, { role: "user", parts: [{ text: newString }] });

      // Handle the Gemini query
      const { html, responseText } = await handleGeminiQuery(
        newString,
        senderId,
        dynamicSystemInstruction
      );

      // Return only the responseText string for classification or other uses
      return responseText?.toString() || "";




    } else if (modelMode === "nvidia-pro") {
      // For Nvidia model, assume image base64 string or text input is provided after "ask "
      let input = newString.trim();

      // If base64 string is not present, try to get from globalchat
      if (!input.startsWith("data:image")) {
        const userId = senderId;
        if (userId && globalchat[userId] && globalchat[userId].base64String) {
          input = globalchat[userId].base64String;
        }
      }

      try {
        // Check if input is base64 image string (simple check)
        const isBase64Image = input.startsWith("data:image");

        let response;
        if (isBase64Image) {
          response = await invokeNvidiaApi("", input, senderId);
        } else {
          response = await invokeNvidiaApi(input, undefined, senderId);
        }

        let responseText = response.choices?.[0]?.message?.content || JSON.stringify(response);
        const rawInput = responseText.trim();
        const cleanedJsonString = rawInput.replace(/^```json\s*|\s*```$/g, '');
        responseText = isSlashEndpoint ? JSON.parse(cleanedJsonString).response : responseText;
        const truncatedText =
          responseText.length > 4096 ? responseText.substring(0, 4093) + "..." : responseText;

        if (!voiceToggle && msgToBeEditedId) {

          const html = converter.makeHtml(truncatedText);
          //  console.log("html",html)
          await client.editMessage(chat, {
            message: msgToBeEditedId,
            text: html,
            replyTo: msgId,
            parseMode: "html",
          });
        } else if (voiceToggle && msgToBeEditedId) {
          const audio = await axios.post(process.env.N8N_AUDIO_WEBHOOK, { message: truncatedText });
          const audioUrl = audio?.data[0]?.url;
          if (audioUrl) {
            queueRequest(replyWithAudio, chat, msgToBeEditedId, msgId, truncatedText, audioUrl);
          }
        } else {
          return responseText
        }
      } catch (error) {
        if (msgToBeEditedId) {
          await client.editMessage(chat, {
            message: msgToBeEditedId,
            text: "Error processing Nvidia API request. Please check the input and try again.",
            replyTo: msgId,
          });
        }
      }
    } else if (modelMode === "custom-openai") {
      // For Custom OpenAI model, assume image base64 string or text input is provided after "ask "
      let input = newString.trim();

      // If base64 string is not present, try to get from globalchat
      if (!input.startsWith("data:image")) {
        const userId = senderId;
        if (userId && globalchat[userId] && globalchat[userId].base64String) {
          input = globalchat[userId].base64String;
        }
      }

      const queryStart = Date.now();
      try {
        console.log('Debug: Entering custom-openai branch, inputLength:', input?.length || 0, 'isSlashEndpoint:', isSlashEndpoint, 'voiceToggle:', voiceToggle, 'msgToBeEditedId:', msgToBeEditedId);
        // Check if input is base64 image string (simple check)
        const isBase64Image = input.startsWith("data:image");
        console.log('Debug: isBase64Image:', isBase64Image);

        // Typing indicator for gram.js MTProto (messages.SetTyping) - skip if null chat
        if (chat !== null) {
          console.log('Available Api actions:', Object.keys(Api).filter(k => k.includes('Action')));
          console.log('Starting typing indicator...');
          try {
            await client.invoke(new Api.messages.SetTyping({
              peer: chat,
              action: new Api.SendMessageTypingAction()
            }));
            console.log('Debug: Typing invoke completed');
          } catch (typingErr) {
            console.error('Debug: Typing indicator failed (continuing without it):', typingErr);
          }
        } else {
          console.log('Debug: Skipping typing indicator due to null chat');
        }
        let response;
        if (isBase64Image) {
          console.log('Debug: Calling invokeCustomOpenAI with empty text, base64 input');
          response = await invokeCustomOpenAI("", input, senderId);
        } else {
          console.log('Debug: Calling invokeCustomOpenAI with text input');
          response = await invokeCustomOpenAI(input, undefined, senderId);
        }
        const proxyTime = Date.now() - queryStart;
        console.log(`[Gemini Query] Custom OpenAI proxy call completed in ${proxyTime}ms, responsePreview:`, JSON.stringify(response).substring(0, 200) + '...');

        let responseText = response.choices?.[0]?.message?.content || JSON.stringify(response);
        console.log('Debug: raw responseText length:', responseText.length);
        const rawInput = responseText.trim();
        const cleanedJsonString = rawInput.replace(/^```json\s*|\s*```$/g, '');
        console.log('Debug: cleanedJsonString length:', cleanedJsonString.length);
        if (isSlashEndpoint) {
          try {
            const parsed = JSON.parse(cleanedJsonString);
            responseText = parsed.response;
            console.log('Debug: Parsed JSON for slash endpoint');
          } catch (parseErr) {
            console.error('Debug: JSON parse error in slash:', parseErr);
            responseText = cleanedJsonString;
          }
        }
        const truncatedText = responseText.length > 4096 ? responseText.substring(0, 4093) + "..." : responseText;
        console.log('Debug: truncatedText length:', truncatedText.length, 'msgToBeEditedId:', msgToBeEditedId, 'voiceToggle:', voiceToggle);

        if (!voiceToggle && msgToBeEditedId) {
          console.log('Debug: Non-voice mode, editing message');
          const html = converter.makeHtml(truncatedText);
          await client.editMessage(chat, {
            message: msgToBeEditedId,
            text: html,
            replyTo: msgId,
            parseMode: "html",
          });
          console.log('Debug: Message edited successfully');
          return responseText;
        } else if (voiceToggle && msgToBeEditedId) {
          console.log('Debug: Voice mode, calling n8n webhook');
          const audio = await axios.post(process.env.N8N_AUDIO_WEBHOOK, { message: truncatedText });
          console.log('Debug: n8n audio response:', audio?.data);
          const audioUrl = audio?.data[0]?.url;
          if (audioUrl) {
            console.log('Debug: Audio URL obtained, queuing replyWithAudio');
            queueRequest(replyWithAudio, chat, msgToBeEditedId, msgId, truncatedText, audioUrl);
            console.log('Debug: Queue request sent');
          } else {
            console.log('Debug: No audio URL, falling back to text edit');
            const html = converter.makeHtml(truncatedText);
            await client.editMessage(chat, {
              message: msgToBeEditedId,
              text: html,
              replyTo: msgId,
              parseMode: "html",
            });
            console.log('Debug: Fallback text edit done');
          }
          return responseText;
        } else {
          console.log('Debug: No edit - voiceToggle:', voiceToggle, 'msgToBeEditedId:', msgToBeEditedId, 'returning responseText');
          console.log(`[Gemini Query] Total custom-openai handling time: ${Date.now() - queryStart}ms`);
          return responseText;
        }
      } catch (error) {
        const totalErrorTime = Date.now() - queryStart;
        console.error(`[Gemini Query] Error in custom-openai block after ${totalErrorTime}ms:`, error);
        const errorMsg = "Error processing Custom OpenAI API request. Please check the input and try again.";
        if (msgToBeEditedId) {
          try {
            await client.editMessage(chat, {
              message: msgToBeEditedId,
              text: errorMsg,
              replyTo: msgId,
            });
            console.log('Debug: Error message edited');
          } catch (editErr) {
            console.error('Debug: Failed to edit error message:', editErr);
          }
        } else {
          console.log('Debug: No msgToBeEditedId for error handling, returning error');
          return errorMsg;
        }
        return errorMsg;
      } finally {
        // Typing auto-clears on message send; no explicit cancel needed
        console.log('Typing indicator should auto-clear on response');
      }
    }
  } catch (err) {
  // Inform the user about the error
  if (msgToBeEditedId && err.code === 429) {
    await client.editMessage(chat, {
      message: msgToBeEditedId,
      text: "Too many requests, try again after a few seconds",
    });
  } else if (chat && msgId) {
    await client.sendMessage(chat, {
      message: "Some error occurred...",
      replyTo: msgId,
    });
  }
  console.error("Error in gemini function:", err);
}
}
