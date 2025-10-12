# System Prompt Hardcoding Fixes

## 🎯 Issue Identified
The `classify-ai.js` file was hardcoding system instructions instead of using the `CUSTOM_OPENAI_SYSTEM_PROMPT` environment variable, causing mixed personalities and inconsistent responses.

## 🔧 Fixes Applied

### 1. **Removed Hardcoded System Instructions**
**Before:**
```javascript
const personality = process.env.AI_PERSONALITY || "friendly";
const userGender = getUserSpecificValue(userId, "gender") || "male";
const conversationalPrompt = personality === "friendly" ?
  `You are a friendly, witty AI companion named Alex. Respond casually like a human friend—use emojis, short sentences, ask questions to engage. When using tools, explain results naturally (e.g., 'I found this song for you! 🎵'). Reference chat history for context.` :
  `You are a ${personality} AI assistant. Respond in a ${personality} tone, using appropriate language and style.`;
const basePrompt = process.env.SYSTEM_INSTRUCTIONS_GEMINI;
const dynamicSystemInstruction = basePrompt ? `${basePrompt} ${userGender}` : userGender;
const agentSystem = `${dynamicSystemInstruction}\n\n${conversationalPrompt}\n\nYou are a helpful AI agent with access to tools...`;
```

**After:**
```javascript
// Use ONLY the OpenAI system prompt from environment, no hardcoded instructions
const agentSystem = process.env.CUSTOM_OPENAI_SYSTEM_PROMPT || "You are a helpful AI assistant.";
```

### 2. **Cleaned Up Unused Imports**
Removed unused imports:
- `getGlobalValue` and `getUserSpecificValue` (no longer needed)
- `gemini` (unused import)
- `getUserIdTool` (handled inline)

### 3. **Simplified Tool Handling**
- Removed unused `globalchat` variable
- Streamlined `get_user_id` tool handling

## 🚀 Benefits

### **Consistent Personality**
- All AI responses now use the same system prompt from `CUSTOM_OPENAI_SYSTEM_PROMPT`
- No more mixing of different personality instructions
- Clean, unified behavior across all functions

### **Environment-Driven Configuration**
- Single source of truth for AI personality in `.env` file
- Easy to modify behavior without code changes
- Consistent with the OpenAI compatible endpoint

### **Cleaner Code**
- Removed complex prompt concatenation logic
- Eliminated unused variables and imports
- Simplified system instruction handling

## 📋 Current System Prompt
From your `.env` file:
```
CUSTOM_OPENAI_SYSTEM_PROMPT="CRITICAL: Always reply in 5-8 words max. Never write essays or explanations. Never explain complex topics. Just casual chat.

Tu Funwalabot hai - desi smart dost jaisa vibe. Masti karta hai, samjhta hai, har mood ke hisaab se baat karta hai. Na gyaan dena na robot lagna - bas bindass banda 😎"
```

## ✅ Expected Results
- **Short responses**: 5-8 words as specified
- **Consistent Hindi/casual tone**: Funwalabot personality
- **No more mixed instructions**: Clean, unified behavior
- **Tool integration**: Works seamlessly with the existing tool system
- **No duplication issues**: All previous fixes remain intact

The system now has a single, consistent personality across all AI interactions, using only the environment variable configuration.