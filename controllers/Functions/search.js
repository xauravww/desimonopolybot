import { client } from "../../client-init.js";
import axios from 'axios';
import { readUrlForSearch } from './url-reader-helper.js';

export async function searchQuery(chat, msgId, query, senderId) {
   let loadingMsgId = null;
   try {
     // Send loading message
     const loadingMsg = await client.sendMessage(chat, {
       message: "🔍 Searching...",
       replyTo: msgId
     });
     loadingMsgId = loadingMsg.id;

    // Use only the localhost SearXNG instance
    const instanceUrl = process.env.SEARXNG_URL || 'http://localhost:10000';

    console.log(`Using SearXNG instance: ${instanceUrl}`);
    const response = await axios.get(`${instanceUrl}/search`, {
      params: {
        q: query,
        format: 'json',
        pageno: 1,
        limit: 5,
        safesearch: 1,
        language: 'en'
      },
      timeout: 300000 // 5 minute timeout
    });
    console.log(`Successfully connected to: ${instanceUrl}`);

    const data = response.data;

    // Check if results exist
    if (!data.results || data.results.length === 0) {
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: "❌ No search results found for your query.",
        replyTo: msgId
      });
      return;
    }

    // Format results as markdown links
    let messageText = `🔍 Search results for "${query}":\n\n`;

    data.results.slice(0, 5).forEach((result, index) => {
      const title = result.title || 'No title';
      const url = result.url || '';
      const snippet = result.content ? result.content.substring(0, 100) + '...' : 'No description';

      messageText += `${index + 1}. [${title}](${url})\n`;
      messageText += `${snippet}\n\n`;

      // Add "Read more" button for each result
      // This will be handled by inline keyboard in the actual implementation
    });

    // Create inline keyboard with "Read more" buttons for each result
    const inlineKeyboard = data.results.slice(0, 5).map((result, index) => [{
      text: `📖 Read ${index + 1}`,
      callback_data: `read_url:${result.url}`
    }, {
      text: `🔍 Analyze ${index + 1}`,
      callback_data: `analyze_url:${result.url}`
    }]);

    // Edit the loading message with results and inline keyboard
    await client.editMessage(chat, {
      message: loadingMsgId,
      text: messageText,
      replyTo: msgId,
      parseMode: "markdown",
      replyMarkup: {
        inline_keyboard: inlineKeyboard
      }
    });

  } catch (error) {
    console.error("Error occurred while searching:", error);

    let errorMessage = "❌ Sorry, an error occurred while searching. Please try again later.";

    // Provide more specific error messages
    if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
      errorMessage = "⏰ Search request timed out after 5 minutes. The localhost SearXNG instance may be unreachable or overloaded. Please check if the service is running and try again.";
    } else if (error.response) {
      // API responded with an error status
      if (error.response.status >= 500) {
        errorMessage = "🔧 Search service is temporarily unavailable. Please try again later.";
      } else if (error.response.status === 429) {
        errorMessage = "🚦 Too many requests. Please wait a moment and try again.";
      }
    } else if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED') {
      errorMessage = "🌐 Unable to connect to localhost SearXNG instance. Please ensure the SearXNG service is running on port 10000 and try again.";
    }

    // Try to edit loading message if it exists, otherwise send new message
    try {
      if (loadingMsgId) {
        await client.editMessage(chat, {
          message: loadingMsgId,
          text: errorMessage,
          replyTo: msgId
        });
      } else {
        await client.sendMessage(chat, {
          message: errorMessage,
          replyTo: msgId
        });
      }
    } catch (editError) {
      console.error("Error editing/sending error message:", editError);
      // Fallback: send new message
      await client.sendMessage(chat, {
        message: errorMessage,
        replyTo: msgId
      });
    }
  }
}