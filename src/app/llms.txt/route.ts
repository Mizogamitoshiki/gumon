import { readFile } from "node:fs/promises";
import path from "node:path";
import { SERVICE_NOTE } from "@/lib/site";

export const dynamic = "force-static";

export async function GET() {
  const guide = await readFile(path.join(process.cwd(), "src/app/llms.txt/guide.txt"), "utf8");
  return new Response(guide.replace("{{serviceNote}}", () => SERVICE_NOTE), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
