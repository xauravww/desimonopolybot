import { client } from "../../client-init.js";
import { readUrlContent } from './url-reader.js';

export async function handleUrlRead(chat, callbackQuery, url) {
  const msgId = callbackQuery.message.message_id;
  const senderId = callbackQuery.from.id;

  try {
    // Send loading message
    const loadingMsg = await client.sendMessage(chat, {
      message: "📖 Reading page content...",
      replyTo: msgId
    });
    const loadingMsgId = loadingMsg.id;

    // Read URL content
    const content = await readUrlContent(url, 15000, {
      maxLength: 4000 // Limit to 4000 characters for Telegram message limit
    });

    // Truncate if too long for Telegram
    let displayContent = content;
    if (content.length > 4000) {
      displayContent = content.substring(0, 4000) + '\n\n... (content truncated)';
    }

    // Format the response
    const messageText = `📖 **Page Content:**\n\n${displayContent}`;

    // Edit the loading message with content
    await client.editMessage(chat, {
      message: loadingMsgId,
      text: messageText,
      replyTo: msgId,
      parseMode: "markdown"
    });

  } catch (error) {
    console.error("Error reading URL:", error);

    let errorMessage = "❌ Sorry, an error occurred while reading the page. Please try again later.";

    if (error.message.includes('timeout')) {
      errorMessage = "⏰ Page load timed out. The website may be slow or unresponsive.";
    } else if (error.message.includes('Invalid URL')) {
      errorMessage = "❌ Invalid URL format.";
    } else if (error.message.includes('HTTP')) {
      errorMessage = "🌐 Unable to access the webpage. It may be down or blocking requests.";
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