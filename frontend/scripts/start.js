const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function findBestHostIp() {
  const nets = os.networkInterfaces();

  // 1. Prefer Wi-Fi or physical Ethernet specifically
  for (const [name, netList] of Object.entries(nets)) {
    if (/wi-?fi|wlan|wireless|ethernet|eth/i.test(name) && !/virtual|vethernet|wsl|hyper-v|loopback/i.test(name)) {
      for (const net of netList) {
        if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('127.')) {
          return net.address;
        }
      }
    }
  }

  // 2. Fallback: look for any standard private IPv4 excluding WSL / Hyper-V
  for (const [name, netList] of Object.entries(nets)) {
    if (/vethernet|wsl|hyper-v|virtual/i.test(name)) continue;
    for (const net of netList) {
      if (net.family === 'IPv4' && !net.internal) {
        if (net.address.startsWith('192.168.') || net.address.startsWith('10.')) {
          return net.address;
        }
      }
    }
  }

  return null;
}

const detectedIp = findBestHostIp();
const envLocalPath = path.resolve(__dirname, '..', '.env.local');
const autoApiUrl =
  !process.env.EXPO_PUBLIC_API_URL && detectedIp
    ? `http://${detectedIp}:5000/api`
    : undefined;

if (detectedIp) {
  console.log(`[AIETNEST] Detected active network IP: ${detectedIp}`);
  process.env.REACT_NATIVE_PACKAGER_HOSTNAME = detectedIp;
  if (autoApiUrl) {
    console.log(`[AIETNEST] Mobile API URL set to: ${autoApiUrl}`);
  }
  try {
    const lines = [
      '# Auto-configured by scripts/start.js',
      `REACT_NATIVE_PACKAGER_HOSTNAME=${detectedIp}`,
      ...(autoApiUrl ? [`EXPO_PUBLIC_API_URL=${autoApiUrl}`] : []),
    ];
    fs.writeFileSync(envLocalPath, lines.join('\n') + '\n');
  } catch (err) {
    // Ignore write error
  }
} else {
  console.log('[AIETNEST] Could not auto-detect Wi-Fi IP, falling back to default.');
}

let userArgs = process.argv.slice(2);
// In Expo SDK 58, --tunnel defaults to Expo hosted service requiring login. Default to ngrok for zero-auth tunnels:
if (userArgs.includes('--tunnel')) {
  const tunnelIdx = userArgs.indexOf('--tunnel');
  const nextArg = userArgs[tunnelIdx + 1];
  if (!nextArg || nextArg.startsWith('-')) {
    userArgs.splice(tunnelIdx + 1, 0, 'ngrok');
  }
}
const args = ['expo', 'start', '-c', ...userArgs];
console.log(`[AIETNEST] Starting Expo: npx ${args.join(' ')}`);

const isWin = process.platform === 'win32';
const childEnv = {
  ...process.env,
  ...(detectedIp ? { REACT_NATIVE_PACKAGER_HOSTNAME: detectedIp } : {}),
  ...(autoApiUrl ? { EXPO_PUBLIC_API_URL: autoApiUrl } : {}),
};
const child = isWin
  ? spawn('cmd.exe', ['/c', 'npx', ...args], {
      stdio: 'inherit',
      env: childEnv,
    })
  : spawn('npx', args, {
      stdio: 'inherit',
      env: childEnv,
    });

child.on('exit', (code) => {
  process.exit(code || 0);
});
