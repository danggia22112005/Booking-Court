import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";

const SKILLS_DIRECTORY = path.join(process.cwd(), "src", "skills");

const skillNameSchema = z
  .string()
  .trim()
  .min(1, "Tên skill không được để trống")
  .transform((value) => (value.endsWith(".md") ? value.slice(0, -3) : value))
  .refine(
    (value) => /^[a-z0-9-]+$/i.test(value),
    "Tên skill chỉ được chứa chữ cái, chữ số và dấu gạch ngang",
  );

export interface LoadedSkill {
  id: string;
  name: string;
  filePath: string;
  frontmatter: Record<string, string>;
  body: string;
  rawContent: string;
}

/**
 * Tách phần YAML frontmatter đơn giản (nếu có) ở đầu file Markdown skill.
 */
function parseSkillMarkdown(
  rawContent: string,
  fallbackId: string,
): { frontmatter: Record<string, string>; body: string } {
  const normalized = rawContent.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);

  if (!match) {
    return {
      frontmatter: { skill_id: fallbackId },
      body: normalized.trim(),
    };
  }

  const frontmatterBlock = match[1] ?? "";
  const body = (match[2] ?? "").trim();
  const frontmatter: Record<string, string> = {};

  for (const line of frontmatterBlock.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("-")) {
      continue;
    }
    const separatorIndex = trimmed.indexOf(":");
    if (separatorIndex > 0) {
      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim();
      if (key && value) {
        frontmatter[key] = value;
      }
    }
  }

  return { frontmatter, body };
}

/**
 * Đọc động nội dung file Runtime Skill (.md) trong thư mục src/skills/ theo tên skill.
 */
export async function loadSkill(skillName: string): Promise<LoadedSkill> {
  const parsedName = skillNameSchema.safeParse(skillName);
  if (!parsedName.success) {
    const reason = parsedName.error.issues.map((issue) => issue.message).join("; ");
    throw new Error(`Tên skill không hợp lệ: ${reason}`);
  }

  const safeSkillId = parsedName.data;
  const resolvedPath = path.resolve(SKILLS_DIRECTORY, `${safeSkillId}.md`);

  // Ngăn chặn path traversal — đảm bảo file nằm hoàn toàn trong src/skills/
  const relativePath = path.relative(SKILLS_DIRECTORY, resolvedPath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error("Đường dẫn skill không hợp lệ.");
  }

  try {
    const rawContent = await fs.readFile(resolvedPath, "utf8");
    const { frontmatter, body } = parseSkillMarkdown(rawContent, safeSkillId);

    return {
      id: frontmatter.skill_id ?? safeSkillId,
      name: frontmatter.name ?? safeSkillId,
      filePath: `src/skills/${safeSkillId}.md`,
      frontmatter,
      body,
      rawContent,
    };
  } catch (error: unknown) {
    console.error(`[SkillLoader] Không thể đọc skill "${safeSkillId}":`, error);
    throw new Error(`Không tìm thấy file skill "${safeSkillId}.md" trong thư mục src/skills/.`);
  }
}

/**
 * Liệt kê danh sách các skill (.md) hiện có trong src/skills/.
 */
export async function listAvailableSkills(): Promise<string[]> {
  try {
    const entries = await fs.readdir(SKILLS_DIRECTORY);
    return entries
      .filter((entry) => entry.endsWith(".md"))
      .map((entry) => entry.slice(0, -3));
  } catch {
    return [];
  }
}
