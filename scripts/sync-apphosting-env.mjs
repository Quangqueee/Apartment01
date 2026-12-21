#!/usr/bin/env node
/**
 * Đồng bộ tự động biến môi trường từ .env.local / .env lên apphosting.yaml + Firebase Secret Manager.
 * - Không bao giờ in giá trị bí mật ra console.
 * - Hỗ trợ --dry-run để kiểm chứng cú pháp YAML và danh sách lệnh CLI trước khi đẩy thật.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import dotenv from "dotenv";

const ROOT = process.cwd();
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID_OVERRIDE || "quang-apartment";
const BACKEND_ID = process.env.FIREBASE_APPHOSTING_BACKEND || "hanoiresidences";
const LOCATION = process.env.FIREBASE_APPHOSTING_LOCATION || "asia-southeast1";
const YAML_PATH = path.join(ROOT, "apphosting.yaml");
const PROD_YAML_PATH = path.join(ROOT, "apphosting.prod.yaml");
const AI_OVERRIDE_KEYS = new Set([
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "GROQ_API_KEY_2",
  "GROQ_API_KEY_3",
]);

const args = new Set(process.argv.slice(2));
const isDryRun = args.has("--dry-run") || args.has("-n");

function loadLocalEnv() {
  const merged = {};
  const files = [".env", ".env.local"];
  const loadedFiles = [];
  for (const rel of files) {
    const full = path.join(ROOT, rel);
    if (fs.existsSync(full)) {
      const parsed = dotenv.parse(fs.readFileSync(full, "utf8"));
      Object.assign(merged, parsed);
      loadedFiles.push(rel);
    }
  }
  if (loadedFiles.length === 0) {
    throw new Error("Không tìm thấy file .env hoặc .env.local ở thư mục gốc.");
  }
  return { env: merged, loadedFiles };
}

/**
 * Parser tối giản & nghiêm ngặt cho khối `env:` của apphosting.yaml
 * (không cần thêm dependency ngoài).
 */
function parseAppHostingYaml(content, label = "apphosting.yaml") {
  const lines = content.split(/\r?\n/);
  const entries = [];
  let inEnv = false;
  let current = null;
  let inAvailability = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (/^env:\s*\[\s*\]\s*$/.test(trimmed)) {
      return [];
    }
    if (/^env:\s*$/.test(trimmed)) {
      inEnv = true;
      continue;
    }
    if (inEnv && !/^\s/.test(raw)) {
      inEnv = false;
      inAvailability = false;
      continue;
    }
    if (!inEnv) continue;

    const varMatch = raw.match(/^\s*-\s*variable:\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/);
    if (varMatch) {
      if (current) entries.push(current);
      current = { variable: varMatch[1], availability: [], line: i + 1 };
      inAvailability = false;
      continue;
    }
    if (!current) {
      throw new Error(`${label}:${i + 1}: Dòng không hợp lệ trong env: "${trimmed}"`);
    }

    const valMatch = raw.match(/^\s+value:\s*(.+?)\s*$/);
    if (valMatch) {
      let val = valMatch[1];
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      current.value = val;
      inAvailability = false;
      continue;
    }

    const secMatch = raw.match(/^\s+secret:\s*([A-Za-z_][A-Za-z0-9_@-]*)\s*$/);
    if (secMatch) {
      current.secret = secMatch[1];
      inAvailability = false;
      continue;
    }

    const inlineAvail = raw.match(/^\s+availability:\s*\[([^\]]*)\]\s*$/);
    if (inlineAvail) {
      current.availability = inlineAvail[1]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      inAvailability = false;
      continue;
    }

    if (/^\s+availability:\s*$/.test(raw)) {
      inAvailability = true;
      continue;
    }

    const availItem = raw.match(/^\s+-\s*(BUILD|RUNTIME)\s*$/);
    if (inAvailability && availItem) {
      current.availability.push(availItem[1]);
      continue;
    }

    throw new Error(`${label}:${i + 1}: Cú pháp không nhận diện được: "${trimmed}"`);
  }

  if (current) entries.push(current);

  const seen = new Set();
  for (const item of entries) {
    if (seen.has(item.variable)) {
      throw new Error(`${label}:${item.line}: Trùng biến ${item.variable}`);
    }
    seen.add(item.variable);
    const hasValue = typeof item.value === "string";
    const hasSecret = typeof item.secret === "string";
    if (hasValue === hasSecret) {
      throw new Error(
        `${label}:${item.line}: Biến ${item.variable} phải có đúng 1 trong 2 trường value hoặc secret.`,
      );
    }
    if (!item.variable.startsWith("NEXT_PUBLIC_") && /(SECRET|TOKEN|API_KEY|PRIVATE_KEY)/.test(item.variable) && hasValue) {
      throw new Error(
        `${label}:${item.line}: CẢNH BÁO BẢO MẬT — ${item.variable} là biến bí mật nhưng đang khai báo bằng value plaintext!`,
      );
    }
  }

  return entries;
}

function syncPublicValuesInYaml(yamlContent, entries, localEnv) {
  let nextContent = yamlContent;
  const updatedVars = [];

  for (const entry of entries) {
    if (typeof entry.value !== "string") continue;
    if (!entry.variable.startsWith("NEXT_PUBLIC_")) continue;
    const localVal = localEnv[entry.variable]?.trim();
    if (localVal === undefined || localVal === entry.value) continue;

    const escapedVar = entry.variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const blockRegex = new RegExp(
      `(-\\s*variable:\\s*${escapedVar}\\r?\\n\\s*value:\\s*)("[^"]*"|'[^']*'|[^\\r\\n]+)`,
    );
    if (blockRegex.test(nextContent)) {
      nextContent = nextContent.replace(blockRegex, `$1${JSON.stringify(localVal)}`);
      updatedVars.push(entry.variable);
    }
  }

  return { nextContent, updatedVars };
}

function runFirebase(cliArgs, stdinValue) {
  const isWin = process.platform === "win32";
  const bin = isWin ? "cmd.exe" : "firebase";
  const finalArgs = isWin ? ["/d", "/s", "/c", `firebase.cmd ${cliArgs.join(" ")}`] : cliArgs;
  const res = spawnSync(bin, finalArgs, {
    cwd: ROOT,
    input: stdinValue,
    encoding: "utf8",
    stdio: [stdinValue !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
  });

  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    const errText = (res.stderr || res.stdout || "").trim();
    throw new Error(`Lệnh firebase thất bại (exit ${res.status}): ${errText}`);
  }
  return (res.stdout || "").trim();
}

function main() {
  const { env: localEnv, loadedFiles } = loadLocalEnv();
  console.log(`[env-sync] Đã nạp biến môi trường từ: ${loadedFiles.join(", ")}`);

  if (!fs.existsSync(YAML_PATH)) {
    throw new Error("Không tìm thấy apphosting.yaml");
  }

  const rawYaml = fs.readFileSync(YAML_PATH, "utf8");
  const entries = parseAppHostingYaml(rawYaml, "apphosting.yaml");

  if (fs.existsSync(PROD_YAML_PATH)) {
    const prodEntries = parseAppHostingYaml(
      fs.readFileSync(PROD_YAML_PATH, "utf8"),
      "apphosting.prod.yaml",
    );
    const legacyDup = prodEntries.filter((e) =>
      ["NEXT_PUBLIC_GA_ID", "NEXT_PUBLIC_GTM_ID", "NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID"].includes(
        e.variable,
      ),
    );
    if (legacyDup.length > 0) {
      throw new Error(
        `apphosting.prod.yaml vẫn còn biến tracking cũ gây đếm trùng: ${legacyDup.map((e) => e.variable).join(", ")}`,
      );
    }
  }

  const { nextContent, updatedVars } = syncPublicValuesInYaml(rawYaml, entries, localEnv);
  if (updatedVars.length > 0) {
    if (isDryRun) {
      console.log(
        `[dry-run] Sẽ cập nhật ${updatedVars.length} biến NEXT_PUBLIC_* trong apphosting.yaml: ${updatedVars.join(", ")}`,
      );
    } else {
      fs.writeFileSync(YAML_PATH, nextContent, "utf8");
      console.log(
        `[env-sync] Đã đồng bộ ${updatedVars.length} biến NEXT_PUBLIC_* vào apphosting.yaml: ${updatedVars.join(", ")}`,
      );
    }
  } else {
    console.log("[env-sync] Các biến NEXT_PUBLIC_* trong apphosting.yaml đã khớp 100% với local.");
  }

  const secretEntries = entries.filter(
    (e) => typeof e.secret === "string" && !AI_OVERRIDE_KEYS.has(e.variable),
  );
  const forbiddenAiInYaml = entries.filter((e) => AI_OVERRIDE_KEYS.has(e.variable));
  if (forbiddenAiInYaml.length > 0) {
    throw new Error(
      `Không khai báo ${forbiddenAiInYaml.map((e) => e.variable).join(", ")} trong apphosting.yaml (giữ nguyên trên overrideEnv để không vượt hạn mức 6 secret miễn phí).`,
    );
  }
  const missingSecrets = [];
  for (const item of secretEntries) {
    const val = localEnv[item.variable]?.trim();
    if (!val) {
      missingSecrets.push(item.variable);
    }
  }

  if (missingSecrets.length > 0) {
    throw new Error(
      `Thiếu giá trị trong .env/.env.local cho các secret: ${missingSecrets.join(", ")}`,
    );
  }

  const secretNames = [...new Set(secretEntries.map((e) => e.secret))];
  console.log(
    `[env-sync] Kiểm tra ${secretNames.length} secret hợp lệ (không in giá trị): ${secretNames.join(", ")}`,
  );

  if (isDryRun) {
    console.log("\n[dry-run] Cú pháp apphosting.yaml & apphosting.prod.yaml: HỢP LỆ.");
    console.log("[dry-run] Các lệnh sẽ thực thi khi chạy thật:");
    for (const item of secretEntries) {
      const len = localEnv[item.variable].trim().length;
      console.log(
        `  -> firebase apphosting:secrets:set ${item.secret} --data-file - --project ${PROJECT_ID} --force --non-interactive  (stdin: ${len} ký tự từ ${item.variable})`,
      );
    }
    console.log(
      `  -> firebase apphosting:secrets:grantaccess ${secretNames.join(",")} --backend ${BACKEND_ID} --location ${LOCATION} --project ${PROJECT_ID} --non-interactive`,
    );
    return;
  }

  for (const item of secretEntries) {
    const secretVal = localEnv[item.variable].trim();
    console.log(`[env-sync] Đang đẩy secret ${item.secret} (${secretVal.length} ký tự)...`);
    runFirebase(
      [
        "apphosting:secrets:set",
        item.secret,
        "--data-file",
        "-",
        "--project",
        PROJECT_ID,
        "--force",
        "--non-interactive",
      ],
      secretVal,
    );
  }

  console.log(
    `[env-sync] Đang cấp quyền đọc ${secretNames.length} secrets cho backend ${BACKEND_ID} (${LOCATION})...`,
  );
  runFirebase([
    "apphosting:secrets:grantaccess",
    secretNames.join(","),
    "--backend",
    BACKEND_ID,
    "--location",
    LOCATION,
    "--project",
    PROJECT_ID,
    "--non-interactive",
  ]);

  console.log("[env-sync] Hoàn tất đồng bộ toàn bộ secrets & cấp quyền App Hosting!");
}

try {
  main();
} catch (err) {
  console.error(`[env-sync] LỖI: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
