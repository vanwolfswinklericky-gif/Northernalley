import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { emitKeypressEvents } from 'node:readline';

if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
  console.error('Run this script in an interactive terminal so the password is not echoed.');
  process.exit(1);
}

emitKeypressEvents(process.stdin);
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('Reviewer password (input hidden): ');

let password = '';
process.stdin.on('keypress', (character, key) => {
  if (key?.ctrl && key.name === 'c') {
    process.stdout.write('\nCancelled.\n');
    process.exit(1);
  }
  if (key?.name === 'return' || key?.name === 'enter') {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write('\n');

    if (password.length < 12 || password.length > 256) {
      password = '';
      console.error('Use a password between 12 and 256 characters.');
      process.exit(1);
    }

    const iterations = 600_000;
    const salt = randomBytes(24);
    const hash = pbkdf2Sync(password, salt, iterations, 64, 'sha512');
    password = '';
    console.log(`pbkdf2-sha512$${iterations}$${salt.toString('base64')}$${hash.toString('base64')}`);
    return;
  }
  if (key?.name === 'backspace') {
    password = password.slice(0, -1);
    return;
  }
  if (!key?.ctrl && character) password += character;
});
