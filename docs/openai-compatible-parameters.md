# OpenAI-Compatible API Parameters Documentation

This document covers all the parameters you can send in the payload to your custom OpenAI-compatible API endpoint.

## Table of Contents
- [Basic Parameters](#basic-parameters)
- [Sampling Parameters](#sampling-parameters)
- [Response Control](#response-control)
- [Reasoning Parameters](#reasoning-parameters)
- [Tool Calling](#tool-calling)
- [Streaming Parameters](#streaming-parameters)
- [Provider-Specific Parameters](#provider-specific-parameters)
- [Example Payloads](#example-payloads)

---

## Basic Parameters

### `model` (required)
**Type:** `string`  
**Description:** The model to use for completion  
**Example:** `"x-ai/grok-code-fast-1"`, `"openai/gpt-4"`, `"anthropic/claude-3-sonnet"`

```json
{
  "model": "x-ai/grok-code-fast-1"
}
```

### `messages` (required)
**Type:** `array`  
**Description:** Array of message objects representing the conversation  
**Format:** Each message has `role` and `content`

```json
{
  "messages": [
    {"role": "system", "content": "You are a helpful assistant"},
    {"role": "user", "content": "Hello!"},
    {"role": "assistant", "content": "Hi there!"},
    {"role": "user", "content": "How are you?"}
  ]
}
```

**Supported Roles:**
- `system` - System instructions
- `user` - User messages
- `assistant` - AI responses
- `tool` - Tool call results

---

## Sampling Parameters

### `temperature`
**Type:** `number`  
**Range:** `0.0` to `2.0`  
**Default:** `1.0`  
**Description:** Controls randomness. Lower = more focused, Higher = more creative

```json
{
  "temperature": 0.7
}
```

### `top_p`
**Type:** `number`  
**Range:** `0.0` to `1.0`  
**Default:** `1.0`  
**Description:** Nucleus sampling. Alternative to temperature

```json
{
  "top_p": 0.9
}
```

### `top_k`
**Type:** `integer`  
**Description:** Limits the number of tokens considered at each step

```json
{
  "top_k": 40
}
```

### `frequency_penalty`
**Type:** `number`  
**Range:** `-2.0` to `2.0`  
**Default:** `0`  
**Description:** Penalizes repeated tokens based on frequency

```json
{
  "frequency_penalty": 0.5
}
```

### `presence_penalty`
**Type:** `number`  
**Range:** `-2.0` to `2.0`  
**Default:** `0`  
**Description:** Penalizes repeated tokens based on presence

```json
{
  "presence_penalty": 0.3
}
```

### `repetition_penalty`
**Type:** `number`  
**Default:** `1.0`  
**Description:** Penalizes repetition (provider-specific)

```json
{
  "repetition_penalty": 1.1
}
```

---

## Response Control

### `max_tokens`
**Type:** `integer`  
**Description:** Maximum number of tokens to generate  
**Note:** Different from `max_completion_tokens`

```json
{
  "max_tokens": 4096
}
```

### `max_completion_tokens`
**Type:** `integer`  
**Description:** Maximum tokens in the completion (OpenAI-style)

```json
{
  "max_completion_tokens": 2048
}
```

### `stop`
**Type:** `string` or `array`  
**Description:** Stop sequences to end generation

```json
{
  "stop": ["</think>", "\n\n"]
}
```

### `seed`
**Type:** `integer`  
**Description:** Seed for deterministic outputs (when supported)

```json
{
  "seed": 12345
}
```

---

## Reasoning Parameters

### `reasoning`
**Type:** `object`  
**Description:** Controls reasoning token behavior

#### Basic Usage
```json
{
  "reasoning": {
    "exclude": true  // Don't include reasoning in response
  }
}
```

#### Effort-Based (OpenAI/Grok style)
```json
{
  "reasoning": {
    "effort": "high",    // "low", "medium", "high"
    "exclude": false     // Include reasoning in response
  }
}
```

#### Token-Based (Anthropic style)
```json
{
  "reasoning": {
    "max_tokens": 2000,  // Specific token limit for reasoning
    "exclude": false
  }
}
```

#### Enable with Defaults
```json
{
  "reasoning": {
    "enabled": true  // Use default reasoning settings
  }
}
```

### Legacy Reasoning Parameters
```json
{
  "include_reasoning": true,  // Deprecated: use reasoning object
  "reasoning_effort": "high"  // Deprecated: use reasoning.effort
}
```

---

## Tool Calling

### `tools`
**Type:** `array`  
**Description:** Available tools/functions for the model to call

```json
{
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "get_weather",
        "description": "Get current weather for a location",
        "parameters": {
          "type": "object",
          "properties": {
            "location": {
              "type": "string",
              "description": "City name"
            },
            "unit": {
              "type": "string",
              "enum": ["celsius", "fahrenheit"],
              "default": "celsius"
            }
          },
          "required": ["location"]
        }
      }
    }
  ]
}
```

### `tool_choice`
**Type:** `string` or `object`  
**Description:** Controls tool usage

```json
{
  "tool_choice": "auto"  // "none", "auto", "required"
}
```

```json
{
  "tool_choice": {
    "type": "function",
    "function": {"name": "get_weather"}
  }
}
```

---

## Streaming Parameters

### `stream`
**Type:** `boolean`  
**Default:** `false`  
**Description:** Enable streaming responses

```json
{
  "stream": true
}
```

### `stream_options`
**Type:** `object`  
**Description:** Streaming configuration

```json
{
  "stream_options": {
    "include_usage": true  // Include token usage in stream
  }
}
```

---

## Provider-Specific Parameters

### OpenRouter Parameters

#### `provider`
**Type:** `object`  
**Description:** Provider routing preferences

```json
{
  "provider": {
    "order": ["OpenAI", "Anthropic"],
    "require_parameters": true,
    "data_collection": "deny"
  }
}
```

#### `models`
**Type:** `array`  
**Description:** Fallback models

```json
{
  "models": ["gpt-4", "claude-3-sonnet", "gpt-3.5-turbo"]
}
```

### Response Format

#### `response_format`
**Type:** `object`  
**Description:** Structured output format

```json
{
  "response_format": {
    "type": "json_object"
  }
}
```

```json
{
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "user_info",
      "schema": {
        "type": "object",
        "properties": {
          "name": {"type": "string"},
          "age": {"type": "number"}
        },
        "required": ["name"]
      }
    }
  }
}
```

### Safety and Moderation

#### `moderation`
**Type:** `boolean`  
**Description:** Enable content moderation

```json
{
  "moderation": true
}
```

---

## Example Payloads

### Basic Chat
```json
{
  "model": "x-ai/grok-code-fast-1",
  "messages": [
    {"role": "user", "content": "Hello!"}
  ],
  "max_tokens": 1000,
  "temperature": 0.7
}
```

### Chat with Reasoning (No Output)
```json
{
  "model": "x-ai/grok-code-fast-1",
  "messages": [
    {"role": "user", "content": "Solve this math problem: 2x + 5 = 15"}
  ],
  "max_tokens": 2000,
  "temperature": 0.3,
  "reasoning": {
    "effort": "high",
    "exclude": true
  }
}
```

### Tool Calling with Streaming
```json
{
  "model": "x-ai/grok-code-fast-1",
  "messages": [
    {"role": "user", "content": "What's the weather in Tokyo?"}
  ],
  "tools": [
    {
      "type": "function",
      "function": {
        "name": "get_weather",
        "description": "Get weather information",
        "parameters": {
          "type": "object",
          "properties": {
            "location": {"type": "string"}
          },
          "required": ["location"]
        }
      }
    }
  ],
  "tool_choice": "auto",
  "stream": true,
  "stream_options": {
    "include_usage": true
  }
}
```

### Creative Writing
```json
{
  "model": "x-ai/grok-code-fast-1",
  "messages": [
    {"role": "system", "content": "You are a creative writer"},
    {"role": "user", "content": "Write a short story about AI"}
  ],
  "max_tokens": 3000,
  "temperature": 1.2,
  "top_p": 0.95,
  "frequency_penalty": 0.3,
  "presence_penalty": 0.1
}
```

### Structured JSON Output
```json
{
  "model": "x-ai/grok-code-fast-1",
  "messages": [
    {"role": "user", "content": "Extract person info: John Doe, 25 years old, software engineer"}
  ],
  "response_format": {
    "type": "json_object"
  },
  "temperature": 0.1
}
```

### Multi-Model Fallback (OpenRouter)
```json
{
  "models": [
    "x-ai/grok-code-fast-1",
    "openai/gpt-4",
    "anthropic/claude-3-sonnet"
  ],
  "messages": [
    {"role": "user", "content": "Explain quantum computing"}
  ],
  "provider": {
    "order": ["xAI", "OpenAI", "Anthropic"]
  }
}
```

---

## Parameter Combinations to Avoid

### ❌ Don't Mix These
```json
{
  "temperature": 0.0,
  "top_p": 0.1  // Don't use both - choose one
}
```

### ❌ Invalid Reasoning Format
```json
{
  "reasoning": false  // Wrong! Use object format
}
```

### ✅ Correct Reasoning Format
```json
{
  "reasoning": {
    "exclude": true
  }
}
```

---

## Testing Your Parameters

### Quick Test Script
```javascript
const testPayload = {
  model: process.env.CUSTOM_OPENAI_MODEL,
  messages: [
    {role: "user", content: "Test message"}
  ],
  max_tokens: 100,
  temperature: 0.7,
  reasoning: {
    exclude: true
  }
};

// Test with your invokeCustomOpenAI function
const response = await invokeCustomOpenAI(
  testPayload.messages[0].content,
  null, // no image
  'test-user',
  null, // default system
  null  // no tools
);
```

---

## Notes

1. **Parameter Support Varies**: Not all parameters work with all models/providers
2. **Reasoning Tokens**: Cost extra but improve response quality
3. **Tool Calling**: Requires compatible models
4. **Streaming**: Better for real-time applications
5. **Temperature vs Top-P**: Use one or the other, not both
6. **Max Tokens**: Different providers handle this differently

---

## Environment Variables Used

Your current setup uses these environment variables:
- `CUSTOM_OPENAI_BASE_URL` - API endpoint
- `CUSTOM_OPENAI_API_KEY` - Authentication
- `CUSTOM_OPENAI_MODEL` - Default model
- `CUSTOM_OPENAI_SYSTEM_PROMPT` - System instructions

---

## Debugging Tips

1. **Check Logs**: Look for parameter validation errors
2. **Start Simple**: Use basic parameters first, then add complexity
3. **Model Compatibility**: Verify your model supports the parameters
4. **Token Limits**: Ensure max_tokens doesn't exceed model limits
5. **API Errors**: 400 errors usually mean invalid parameter format

---

*Last Updated: December 2024*
*Compatible with: OpenRouter, OpenAI, Anthropic, xAI, and other OpenAI-compatible APIs*