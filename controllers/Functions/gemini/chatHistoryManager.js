const TOKEN_LIMIT = 909999; // Token limit for pruning

// Function to calculate token count for a message
function calculateTokenCount(text) {
  // Estimate token count based on character length (average: 4 characters per token)
  return Math.ceil(text.length / 4);
}

// Function to clean reasoning artifacts from content
function cleanReasoningFromContent(content) {
  if (!content) return "";
  
  let cleaned = content;
  
  // Remove reasoning patterns before storing in history
  cleaned = cleaned.replace(/## Final Answer[\s\S]*$/i, '');
  cleaned = cleaned.replace(/\\boxed\{([^}]+)\}/g, '$1');
  cleaned = cleaned.replace(/First,.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/Let me.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I need to.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I should.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/I'll.*?(?=\n\n|\n[A-Z]|$)/gs, '');
  cleaned = cleaned.replace(/## .*$/gm, '');
  cleaned = cleaned.replace(/### .*$/gm, '');
  cleaned = cleaned.replace(/Step \d+:.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/\d+\.\s+.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/Therefore,.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/In conclusion,.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/To summarize,.*?(?=\n|$)/g, '');
  cleaned = cleaned.replace(/\*\*.*?\*\*/g, '');
  cleaned = cleaned.replace(/A:\s*/g, '');
  cleaned = cleaned.replace(/Answer:\s*/g, '');
  cleaned = cleaned.replace(/Response:\s*/g, '');
  
  // Clean up whitespace
  cleaned = cleaned.replace(/\n+/g, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ');
  cleaned = cleaned.trim();
  
  return cleaned;
}

// Function to prune history if it exceeds the token limit
function pruneHistory(history) {
  // More aggressive pruning - keep only last 8 messages + system (total 9)
  if (history.length > 9) {
    const systemMessage = history[0];
    const recentMessages = history.slice(-8);
    history.length = 0;
    history.push(systemMessage, ...recentMessages);
  }

  // Calculate total token count including system prompt
  let tokenCount = history.reduce((sum, msg) => {
    const text = msg.parts ? (msg.parts[0]?.text || "") : (msg.content || "");
    return sum + calculateTokenCount(text);
  }, 0);

  // More aggressive token pruning - lower limit to prevent context overflow
  const EFFECTIVE_TOKEN_LIMIT = 4000; // Much lower limit for stability
  
  // Prune only messages after the first (system prompt) if still over token limit
  while (tokenCount > EFFECTIVE_TOKEN_LIMIT && history.length > 2) {
    const removedMsg = history[1]; // oldest non-system
    const text = removedMsg.parts ? (removedMsg.parts[0]?.text || "") : (removedMsg.content || "");
    tokenCount -= calculateTokenCount(text);
    history.splice(1, 1);
  }
  
  // Emergency pruning if still too large
  if (tokenCount > EFFECTIVE_TOKEN_LIMIT && history.length > 1) {
    console.warn(`[ChatHistory] Emergency pruning activated, clearing all but system message`);
    const systemMessage = history[0];
    history.length = 0;
    history.push(systemMessage);
  }
}



// Class to manage chat histories per senderId
import { getGlobalValue, setGlobalValue, getUserSpecificValue } from "../../utils/global-context.js";

class ChatHistoryManager {
  constructor() {
    this.globalKey = "nvidiaChatHistories";
    this.chatHistories = getGlobalValue(this.globalKey) || {};
  }

  getHistory(senderId, systemInstruction) {
    if (!this.chatHistories[senderId]) {
      this.chatHistories[senderId] = [
        { role: "system", content: systemInstruction }
      ];
      setGlobalValue(this.globalKey, this.chatHistories);
    }
    return this.chatHistories[senderId];
  }

  addMessage(senderId, message, systemInstruction) {
    const history = this.getHistory(senderId, systemInstruction);
    
    // Validate message structure
    if (!message || !message.role) {
      console.warn(`[ChatHistory] Invalid message structure for ${senderId}`);
      return;
    }
    
    // Prevent duplicate consecutive messages
    const lastMessage = history[history.length - 1];
    if (lastMessage && lastMessage.role === message.role) {
      const lastContent = lastMessage.content || (lastMessage.parts?.[0]?.text || "");
      const newContent = message.content || (message.parts?.[0]?.text || "");
      
      if (lastContent.trim() === newContent.trim()) {
        console.log(`[ChatHistory] Preventing duplicate message for ${senderId}`);
        return;
      }
    }
    
    // Sanitize message content and remove reasoning artifacts
    let content = message.content || (message.parts?.[0]?.text || "");
    
    // Clean reasoning artifacts from content before storing
    content = cleanReasoningFromContent(content);
    
    const sanitizedMessage = {
      role: message.role,
      content: content,
      parts: [{ text: content }]
    };
    
    // Ensure content is clean and not too long
    if (sanitizedMessage.content.length > 1000) {
      sanitizedMessage.content = sanitizedMessage.content.substring(0, 1000) + "...";
      sanitizedMessage.parts = [{ text: sanitizedMessage.content }];
    }
    
    history.push(sanitizedMessage);
    pruneHistory(history);
    setGlobalValue(this.globalKey, this.chatHistories);
  }

  // New method to clear chat history for a specific sender
  clearHistory(senderId) {
    if (this.chatHistories[senderId]) {
      delete this.chatHistories[senderId];
      setGlobalValue(this.globalKey, this.chatHistories);
      console.log(`[ChatHistory] Cleared history for ${senderId}`);
    }
  }

  // Method to detect and clean corrupted history
  cleanCorruptedHistory(senderId) {
    const history = this.chatHistories[senderId];
    if (!history) return;

    let cleaned = false;
    for (let i = history.length - 1; i >= 0; i--) {
      const message = history[i];
      const content = message.content || (message.parts?.[0]?.text || "");
      
      // Check for corruption indicators including reasoning artifacts
      if (content.length > 2000 || 
          /(.{10,}?)\1{3,}/.test(content) || 
          /[^\x00-\x7F]{50,}/.test(content) ||
          /## Final Answer/.test(content) ||
          /Step \d+:/.test(content) ||
          /First,.*Let me.*I need to/.test(content)) {
        console.log(`[ChatHistory] Removing corrupted/reasoning message at index ${i} for ${senderId}`);
        history.splice(i, 1);
        cleaned = true;
      }
    }

    if (cleaned) {
      setGlobalValue(this.globalKey, this.chatHistories);
      console.log(`[ChatHistory] Cleaned corrupted history for ${senderId}`);
    }
  }
}

export default new ChatHistoryManager();
