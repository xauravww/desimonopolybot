import { client } from "../../client-init.js";
import { analyzeUrlForSearch } from './url-reader-helper.js';

export async function handleFullContent(chat, callbackQuery) {
  const callbackData = callbackQuery.query.data.toString();
  const url = callbackData.replace('full_content:', '');
  const msgId = callbackQuery.message.message_id;
  const senderId = callbackQuery.from.id;

  console.log('Debug: handleFullContent called with callbackData:', callbackData);

  try {
    // Send loading message
    const loadingMsg = await client.sendMessage(chat, {
      message: "📖 Getting full content...",
      replyTo: msgId
    });
    const loadingMsgId = loadingMsg.id;

    // Analyze URL with full content
    const result = await analyzeUrlForSearch(url, {
      maxLength: 12000, // Allow more content for full view
      analyze: false // Skip AI analysis for full content
    });

    if (result.error) {
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: `❌ ${result.error}`
      });
      return;
    }

    // Check if content is too long and split into multiple messages
    const maxMessageLength = 4000; // Telegram's message limit
    if (result.fullContent.length > maxMessageLength) {
      // Split into chunks of max 4000 characters, max 5 messages
      const chunks = [];
      let remainingText = result.fullContent;
      for (let i = 0; i < 5 && remainingText.length > 0; i++) {
        const chunkSize = Math.min(maxMessageLength, remainingText.length);
        chunks.push(remainingText.substring(0, chunkSize));
        remainingText = remainingText.substring(chunkSize);
      }

      // Send first message with title
      const firstMessageText = `📖 **Full Content:**\n\n${chunks[0]}`;
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: firstMessageText,
        replyTo: msgId,
        parseMode: "markdown"
      });

      // Send remaining chunks as separate messages
      for (let i = 1; i < chunks.length; i++) {
        await client.sendMessage(chat, {
          message: chunks[i],
          replyTo: msgId,
          parseMode: "markdown"
        });
      }
    } else {
      // Single message for shorter content
      const messageText = `📖 **Full Content:**\n\n${result.fullContent}`;
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: messageText,
        replyTo: msgId,
        parseMode: "markdown"
      });
    }

  } catch (error) {
    console.error("Error in handleFullContent:", error);
    await client.sendMessage(chat, {
      message: "❌ Sorry, an error occurred while getting full content.",
      replyTo: msgId
    });
  }
}

export async function handleLinksOnly(chat, callbackQuery) {
  const callbackData = callbackQuery.query.data.toString();
  const url = callbackData.replace('links_only:', '');
  const msgId = callbackQuery.message.message_id;
  const senderId = callbackQuery.from.id;

  console.log('Debug: handleLinksOnly called with callbackData:', callbackData);

  try {
    // Send loading message
    const loadingMsg = await client.sendMessage(chat, {
      message: "🔗 Extracting links...",
      replyTo: msgId
    });
    const loadingMsgId = loadingMsg.id;

    // Analyze URL to get links
    const result = await analyzeUrlForSearch(url, {
      analyze: false // Skip AI analysis
    });

    if (result.error) {
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: `❌ ${result.error}`
      });
      return;
    }

    let linksText = "🔗 **Links found on the page:**\n\n";
    if (result.links && result.links.length > 0) {
      result.links.forEach((link, index) => {
        linksText += `${index + 1}. ${link}\n`;
      });
    } else {
      linksText += "No links found on this page.";
    }

    // Truncate if too long
    if (linksText.length > 4000) {
      linksText = linksText.substring(0, 4000) + '\n\n... (truncated)';
    }

    await client.editMessage(chat, {
      message: loadingMsgId,
      text: linksText,
      replyTo: msgId,
      parseMode: "markdown"
    });

  } catch (error) {
    console.error("Error in handleLinksOnly:", error);
    await client.sendMessage(chat, {
      message: "❌ Sorry, an error occurred while extracting links.",
      replyTo: msgId
    });
  }
}

export async function handleAnalyzeUrl(chat, callbackQuery) {
  const callbackData = callbackQuery.query.data.toString();
  const url = callbackData.replace('analyze_url:', '');
  const msgId = callbackQuery.message.message_id;
  const senderId = callbackQuery.from.id;

  console.log('Debug: handleAnalyzeUrl called with callbackData:', callbackData);

  try {
    // Send loading message
    const loadingMsg = await client.sendMessage(chat, {
      message: "🔍 Analyzing page...",
      replyTo: msgId
    });
    const loadingMsgId = loadingMsg.id;

    // Analyze URL with AI
    const result = await analyzeUrlForSearch(url, {
      analyze: true,
      maxLength: 8000
    });

    if (result.error) {
      await client.editMessage(chat, {
        message: loadingMsgId,
        text: `❌ ${result.error}`
      });
      return;
    }

    const messageText = `🔍 **Page Analysis:**\n\n${result.analysis}`;

    // Truncate if too long
    if (messageText.length > 4000) {
      messageText = messageText.substring(0, 4000) + '\n\n... (analysis truncated)';
    }

    await client.editMessage(chat, {
      message: loadingMsgId,
      text: messageText,
      replyTo: msgId,
      parseMode: "markdown"
    });

  } catch (error) {
    console.error("Error in handleAnalyzeUrl:", error);
    await client.sendMessage(chat, {
      message: "❌ Sorry, an error occurred while analyzing the page.",
      replyTo: msgId
    });
  }
}