document.addEventListener('DOMContentLoaded', async () => {
  const resumePathInput = document.getElementById('resumePath');
  const resumeContentTextarea = document.getElementById('resumeContent');
  const apiEndpointInput = document.getElementById('apiEndpoint');
  const apiModelInput = document.getElementById('apiModel');
  const apiTokenInput = document.getElementById('apiToken');
  const autoEvaluateCheckbox = document.getElementById('autoEvaluate');
  const saveBtn = document.getElementById('saveBtn');
  const testBtn = document.getElementById('testBtn');
  const statusDiv = document.getElementById('status');

  // Load saved settings
  const settings = await chrome.storage.sync.get([
    'resumePath',
    'resumeContent',
    'apiEndpoint',
    'apiModel',
    'apiToken',
    'autoEvaluate'
  ]);

  resumePathInput.value = settings.resumePath || '';
  resumeContentTextarea.value = settings.resumeContent || '';
  apiEndpointInput.value = settings.apiEndpoint || 'https://api.openai.com/v1/chat/completions';
  apiModelInput.value = settings.apiModel || 'gpt-4o-mini';
  apiTokenInput.value = settings.apiToken || '';
  autoEvaluateCheckbox.checked = settings.autoEvaluate !== false; // Default to true

  // Save settings
  saveBtn.addEventListener('click', async () => {
    const resumePath = resumePathInput.value.trim();
    const resumeContent = resumeContentTextarea.value.trim();
    const apiEndpoint = apiEndpointInput.value.trim();
    const apiModel = apiModelInput.value.trim();
    const apiToken = apiTokenInput.value.trim();

    // Validation
    if (!resumePath && !resumeContent) {
      showStatus('Please provide either a resume URL or paste your resume content', 'error');
      return;
    }

    if (!apiEndpoint || !apiModel || !apiToken) {
      showStatus('Please fill in all API configuration fields', 'error');
      return;
    }

    try {
      await chrome.storage.sync.set({
        resumePath,
        resumeContent,
        apiEndpoint,
        apiModel,
        apiToken,
        autoEvaluate: autoEvaluateCheckbox.checked
      });

      showStatus('Settings saved successfully!', 'success');
    } catch (error) {
      showStatus(`Failed to save settings: ${error.message}`, 'error');
    }
  });

  // Helper function to determine which token parameter to use based on model
  function getTokenParameter(model) {
    // GPT-4o and newer models use max_completion_tokens
    // Older models use max_tokens
    const newModels = ['gpt-4o', 'gpt-4.5', 'gpt-5', 'o1', 'o3'];

    // Check if model name starts with any of the new model prefixes
    const isNewModel = newModels.some(prefix => model.toLowerCase().startsWith(prefix));

    return isNewModel ? 'max_completion_tokens' : 'max_tokens';
  }

  // Helper function to check if model supports temperature parameter
  function supportsTemperature(model) {
    // o1, o3, and gpt-5 series models don't support custom temperature
    const noTemperatureModels = ['o1', 'o3', 'gpt-5'];

    // Check if model name starts with any of the restricted model prefixes
    const isRestricted = noTemperatureModels.some(prefix => model.toLowerCase().startsWith(prefix));

    return !isRestricted;
  }

  // Test API connection
  testBtn.addEventListener('click', async () => {
    const apiEndpoint = apiEndpointInput.value.trim();
    const apiModel = apiModelInput.value.trim();
    const apiToken = apiTokenInput.value.trim();

    if (!apiEndpoint || !apiModel || !apiToken) {
      showStatus('Please fill in all API configuration fields first', 'error');
      return;
    }

    testBtn.disabled = true;
    showStatus('Testing API connection...', 'info');

    try {
      // Determine which token parameter to use
      const tokenParam = getTokenParameter(apiModel);

      // Build request body
      const requestBody = {
        model: apiModel,
        messages: [
          {
            role: 'user',
            content: 'Hello, this is a test message. Please respond with "API connection successful".'
          }
        ]
      };

      // Add temperature only if the model supports it
      if (supportsTemperature(apiModel)) {
        requestBody.temperature = 0.7;
      }

      // Add the appropriate token parameter
      requestBody[tokenParam] = 50;

      const response = await fetch(apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiToken}`
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API returned status ${response.status}: ${errorText}`);
      }

      const data = await response.json();
      const content = data.choices[0].message.content;

      showStatus(`API connection successful! Response: ${content}`, 'success');
    } catch (error) {
      showStatus(`API test failed: ${error.message}`, 'error');
    } finally {
      testBtn.disabled = false;
    }
  });

  function showStatus(message, type) {
    statusDiv.textContent = message;
    statusDiv.className = `status visible ${type}`;

    // Auto-hide success messages after 5 seconds
    if (type === 'success') {
      setTimeout(() => {
        statusDiv.classList.remove('visible');
      }, 5000);
    }
  }
});
