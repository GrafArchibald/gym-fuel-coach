import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const plistPath = path.join(rootDir, 'ios', 'App', 'App', 'Info.plist');
const iconSrc = path.join(rootDir, 'assets', 'icon-1024.png');
const iconDst = path.join(
  rootDir,
  'ios',
  'App',
  'App',
  'Assets.xcassets',
  'AppIcon.appiconset',
  'AppIcon-512@2x.png'
);

if (!fs.existsSync(plistPath)) {
  console.error('Info.plist nicht gefunden. Bitte zuerst `npx cap add ios` ausführen.');
  process.exit(1);
}

let plist = fs.readFileSync(plistPath, 'utf8');

// 1. Set CFBundleDisplayName = GymCoach
if (/<key>CFBundleDisplayName<\/key>\s*<string>[^<]*<\/string>/.test(plist)) {
  plist = plist.replace(
    /<key>CFBundleDisplayName<\/key>\s*<string>[^<]*<\/string>/,
    '<key>CFBundleDisplayName</key>\n\t<string>GymCoach</string>'
  );
} else {
  plist = plist.replace(
    /<\/dict>\s*<\/plist>/,
    '\t<key>CFBundleDisplayName</key>\n\t<string>GymCoach</string>\n</dict>\n</plist>'
  );
}

// 2. Ensure ITSAppUsesNonExemptEncryption = false
if (!plist.includes('ITSAppUsesNonExemptEncryption')) {
  plist = plist.replace(
    /<\/dict>\s*<\/plist>/,
    '\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n</dict>\n</plist>'
  );
}

// 3. Register custom URL scheme `gymcoach://` for Apple Health Shortcuts sync
if (!plist.includes('<string>gymcoach</string>')) {
  const urlTypesBlock = `\t<key>CFBundleURLTypes</key>
\t<array>
\t\t<dict>
\t\t\t<key>CFBundleURLName</key>
\t\t\t<string>com.ruben.gymfuelcoach</string>
\t\t\t<key>CFBundleURLSchemes</key>
\t\t\t<array>
\t\t\t\t<string>gymcoach</string>
\t\t\t</array>
\t\t</dict>
\t</array>
`;
  plist = plist.replace(/<\/dict>\s*<\/plist>/, `${urlTypesBlock}</dict>\n</plist>`);
}

fs.writeFileSync(plistPath, plist, 'utf8');
console.log('Patched Info.plist with CFBundleDisplayName=GymCoach and URL scheme gymcoach://');

if (fs.existsSync(iconSrc) && fs.existsSync(path.dirname(iconDst))) {
  fs.copyFileSync(iconSrc, iconDst);
  console.log('Copied custom 1024x1024 iOS AppIcon to', iconDst);
}
