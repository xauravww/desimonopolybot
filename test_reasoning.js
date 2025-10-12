import { invokeCustomOpenAI } from './controllers/Functions/gemini/openai-compatible.js';

async function testReasoning() {
  console.log('Testing reasoning parameters...\n');

  // Test 1: Basic exclude
  console.log('Test 1: exclude=true');
  try {
    const result1 = await invokeCustomOpenAI('What is 2+2?', null, 'test_user', 'You are a helpful assistant.', null, { exclude: true });
    console.log('Response:', result1.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error.message);
  }

  // Test 2: Effort high
  console.log('\nTest 2: effort=high');
  try {
    const result2 = await invokeCustomOpenAI('What is 2+2?', null, 'test_user', 'You are a helpful assistant.', null, { effort: 'high', exclude: false });
    console.log('Response:', result2.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error.message);
  }

  // Test 3: Max tokens
  console.log('\nTest 3: max_tokens=100');
  try {
    const result3 = await invokeCustomOpenAI('What is 2+2?', null, 'test_user', 'You are a helpful assistant.', null, { max_tokens: 100, exclude: false });
    console.log('Response:', result3.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error.message);
  }

  // Test 4: Enabled
  console.log('\nTest 4: enabled=true');
  try {
    const result4 = await invokeCustomOpenAI('What is 2+2?', null, 'test_user', 'You are a helpful assistant.', null, { enabled: true });
    console.log('Response:', result4.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error.message);
  }

  // Test 5: No reasoning (default)
  console.log('\nTest 5: No reasoning');
  try {
    const result5 = await invokeCustomOpenAI('What is 2+2?', null, 'test_user', 'You are a helpful assistant.');
    console.log('Response:', result5.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error.message);
  }

  console.log('\nAll tests completed.');
}

// Run the test
testReasoning().catch(console.error);