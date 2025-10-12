import { client } from "../../client-init.js";
import { readUrlContent } from './url-reader.js';
import { gemini } from './gemini/query_gemini-api.js';

export async function handleUrlSummarize(event) {
  const callbackData = event.query.data.toString();
  const url = callbackData.replace('summarize_url:', '');
  const chat = await event.getChat();
  const msgId = event.query.msgId;

  try {
    // Send loading message
    const loadingMsg = await client.sendMessage(chat, {
      message: "📝 Generating summary...",
      replyTo: msgId
    });
    const loadingMsgId = loadingMsg.id;

    // Read URL content
    const content = await readUrlContent(url, 15000, {
      maxLength: 8000 // Get more content for better summary
    });

    if (!content || content.trim().length === 0) {
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: "❌ Unable to read page content for summarization."
      });
      return;
    }

    // Create summary prompt
    const summaryPrompt = `Please provide a concise summary of the following webpage content. Focus on the main topics, key points, and important information. Keep the summary under 500 words.

URL: ${url}

Content:
${content}

Summary:`;

    // Generate summary using Gemini
    const summary = await gemini(chat, msgId, summaryPrompt, false);

    // Format the response
    const messageText = `📝 **Page Summary:**\n\n${summary}`;

    // Edit the loading message with summary
    await client.editMessage(chat, {
      message: loadingMsgId,
      text: messageText,
      replyTo: msgId,
      parseMode: "markdown"
    });

  } catch (error) {
    console.error("Error summarizing URL:", error);

    let errorMessage = "❌ Sorry, an error occurred while generating the summary. Please try again later.";

    if (error.message.includes('timeout')) {
      errorMessage = "⏰ Summary generation timed out. The content may be too long.";
    } else if (error.message.includes('Invalid URL')) {
      errorMessage = "❌ Invalid URL format.";
    } else if (error.message.includes('HTTP')) {
      errorMessage = "🌐 Unable to access the webpage.";
    }

    try {
      await client.sendMessage(chat, {
        message: errorMessage,
        replyTo: msgId
      });
    } catch (sendError) {
      console.error("Error sending error message:", sendError);
    }
  }
}