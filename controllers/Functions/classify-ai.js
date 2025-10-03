import { getGlobalValue, getUserSpecificValue } from "../utils/global-context.js";
import { gemini } from "./gemini/query_gemini-api.js";
import { client } from "../../client-init.js";
import { invokeCustomOpenAI } from "./gemini/openai-compatible.js";

/**
 * AI-based message classification function.
 * Sends the message to the AI with a classification system prompt.
 * Returns an object with endpoint flag, message, and download boolean.
 * 
 * @param {string} text - The user message text to classify.
 * @returns {Promise<{endpoint: string, message: string, download: boolean}>}
 */

const globalchat = {}

export async function classifyAI(text, message, userId, chat) {
  // System prompt for classification
  const basePrompt = process.env.SYSTEM_INSTRUCTIONS_GEMINI
  const userGender = getUserSpecificValue(userId, "gender") || "male";
  const dynamicSystemInstruction = basePrompt ? `${basePrompt} ${userGender}` : userGender;
  const classificationPrompt = `
You are a message classifier

Classify the given message into one of the following endpoints based on its intent. Return only a JSON object in the format:

\`\`\`json
{ "endpoint": "<selected_endpoint>", "message": "<concise English-translated request>", "download": <true_or_false> ,"response": "<response-when-ask-endpoint-used>" }
\`\`\`

When something is not clear, use only \`/ask\`. Do not use \`/song\` unless the name of a music/song is explicitly mentioned for download or related actions.Always add a response field when an something is not clear or /ask endpoint is used.

### Endpoint Selection Criteria:
1. **/gif**: Use this when the message requests a random GIF.
2. **/gen**: Use this **only** for image generation requests or when the user explicitly asks to create graphics, artwork, or something visual. If unclear, use \`/ask\`.
3. **/ask**: Use this for general questions, requests for code, explanations, or text-based information.
4. **/help**: Use this if the user is asking for help.
5. **/start**: Use this if the user wants to restart the bot.
6. **/about**: Use this if the user asks for information about you.
7. **/song**: Use this only when the name of a music/song is explicitly mentioned for download or similar actions; otherwise, use \`/ask\`.

### Additional Instructions:

\`\`\`js
const allCommands = [
  '/feed', '/isign', '/vsign', '/gif', 'gif', '/fun', 'fun', '/ping', 'ping',
  '/userid', 'userid', '/stop', 'stop', '/ask', 'ask', '/gen', '/song',
  '/lyrics', 'lyrics', '/about', 'about', '/start', 'start', '/help', 'help', '/set', 'set'
];
\`\`\`

If the message is asking for code, explanations, or general knowledge, classify it under \`/ask\` instead of \`/gen\`.
`;
  //not using classification prompt , will use it in future , by default /ask will be called

  if (!text && !message) return

  let prompt = text || "";
  let imageDataUri = null;
  let caption = text || message?.message || "";

  // Detect if message has image (photo or image document)
  if (message && (message.photo || (message.media && message.media.document && message.media.document.mimeType && message.media.document.mimeType.startsWith('image/')))) {
    try {
      // Send typing before download for vision
      await client.invoke(new Api.messages.SetTyping({
        peer: chat,
        action: new Api.SendMessageTypingAction()
      }));
      const buffer = await client.downloadMedia(message);
      let mimeType = 'image/jpeg';
      if (message.media?.document?.mimeType) {
        mimeType = message.media.document.mimeType;
      } else if (message.photo) {
        // For photos, assume jpeg or check sizes, but default jpeg
        mimeType = 'image/jpeg';
      }
      const base64String = buffer.toString('base64');
      imageDataUri = `data:${mimeType};base64,${base64String}`;
      prompt = caption ? `Analyze this image based on the caption: ${caption}` : 'Analyze this image:';
    } catch (err) {
      console.error('Error downloading image in classifyAI:', err);
      // Fallback to text-only if download fails
    }
  }

  console.log('Debug: classifyAI preparing AI call, isVision:', !!imageDataUri, 'prompt length:', prompt.length);

  // Call unified AI via openai-compatible (handles text or vision, backend fallback)
  const responseData = await invokeCustomOpenAI(prompt, imageDataUri, userId, dynamicSystemInstruction);
  const aiResponse = responseData.choices[0]?.message?.content || "Unable to process the request.";

  console.log('Debug: AI response obtained in classifyAI:', aiResponse.substring(0, 100) + '...');

  // For now, treat as /ask and return response for editing
  let classification = {
    endpoint: "/ask",
    message: text || prompt,
    download: false,
    response: aiResponse
  };

  return classification;
}
