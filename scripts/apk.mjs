// Builds a test APK that opens your game server.  Usage: npm run apk -- https://your-domain.com
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const url = process.argv[2]?.replace(/\/$/, "");
if (!url || !/^https?:\/\/[^/]+$/.test(url)) {
  console.error("Give the address of your running game, for example: npm run apk -- https://ludo.example.com");
  process.exit(1);
}
const sdk = process.env.ANDROID_HOME ?? path.join(homedir(), "AppData", "Local", "Android", "Sdk");
if (existsSync(sdk) && !existsSync("android/local.properties")) writeFileSync("android/local.properties", `sdk.dir=${sdk.replace(/\\/g, "/")}\n`);

execSync("npx cap sync android", { stdio: "inherit", env: { ...process.env, CAP_SERVER_URL: url } });
execSync(process.platform === "win32" ? ".\\gradlew.bat assembleDebug" : "./gradlew assembleDebug", { cwd: "android", stdio: "inherit" });
copyFileSync("android/app/build/outputs/apk/debug/app-debug.apk", "ludo-royale.apk");
console.log(`\nludo-royale.apk is ready. It opens ${url}`);
