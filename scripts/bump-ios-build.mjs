import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const appPlistPath = resolve(root, 'ios/Fitpingi/Info.plist');
const widgetPlistPath = resolve(root, 'ios/ExpoWidgetsTarget/Info.plist');
const pbxprojPath = resolve(root, 'ios/Fitpingi.xcodeproj/project.pbxproj');

if (!existsSync(appPlistPath) || !existsSync(pbxprojPath)) {
  console.log('bump-ios-build: ios/ project not found, skipping.');
  process.exit(0);
}

const appPlist = readFileSync(appPlistPath, 'utf8');
const match = appPlist.match(
  /<key>CFBundleVersion<\/key>\s*<string>(\d+)<\/string>/,
);
if (!match) {
  console.error('bump-ios-build: CFBundleVersion not found in Fitpingi/Info.plist');
  process.exit(1);
}

const current = Number(match[1]);
const explicitArg = process.argv[2];
const next = explicitArg !== undefined ? Number(explicitArg) : current + 1;
if (!Number.isInteger(next) || next < 1) {
  console.error(`bump-ios-build: invalid target build number "${explicitArg}"`);
  process.exit(1);
}

const replaceBundleVersion = (content) =>
  content.replace(
    /(<key>CFBundleVersion<\/key>\s*<string>)\d+(<\/string>)/,
    `$1${next}$2`,
  );

writeFileSync(appPlistPath, replaceBundleVersion(appPlist), 'utf8');

if (existsSync(widgetPlistPath)) {
  const widgetPlist = readFileSync(widgetPlistPath, 'utf8');
  writeFileSync(widgetPlistPath, replaceBundleVersion(widgetPlist), 'utf8');
}

const pbxproj = readFileSync(pbxprojPath, 'utf8')
  .replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${next};`)
  .replace(/MARKETING_VERSION = 1\.0;/g, 'MARKETING_VERSION = 1.0.0;');
writeFileSync(pbxprojPath, pbxproj, 'utf8');

console.log(`bump-ios-build: ${current} -> ${next}`);
