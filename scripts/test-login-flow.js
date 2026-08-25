async function testLogin() {
  console.log('--- 1. Testing Health Endpoint directly on Port 4000 ---');
  try {
    const healthRes = await fetch('http://localhost:4000/api/health');
    const healthJson = await healthRes.json();
    console.log('Health Response status:', healthRes.status, JSON.stringify(healthJson));
  } catch (err) {
    console.error('Health request failed:', err.message);
  }

  console.log('\n--- 2. Testing Login via Vite Proxy on Port 5173 ---');
  try {
    const loginRes = await fetch('http://localhost:5173/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@acme.dev',
        password: 'password123',
      }),
    });
    console.log('Login Response status:', loginRes.status);
    console.log('Login Content-Type:', loginRes.headers.get('content-type'));
    const loginJson = await loginRes.json();
    console.log('Login JSON Response:', JSON.stringify(loginJson, null, 2));
  } catch (err) {
    console.error('Login request failed:', err.message);
  }

  console.log('\n--- 3. Testing Invalid Password via Vite Proxy on Port 5173 ---');
  try {
    const invalidRes = await fetch('http://localhost:5173/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@acme.dev',
        password: 'wrongpassword',
      }),
    });
    console.log('Invalid Password Response status:', invalidRes.status);
    console.log('Invalid Password Content-Type:', invalidRes.headers.get('content-type'));
    const invalidJson = await invalidRes.json();
    console.log('Invalid Password JSON Response:', JSON.stringify(invalidJson, null, 2));
  } catch (err) {
    console.error('Invalid password request failed:', err.message);
  }
}

testLogin();
