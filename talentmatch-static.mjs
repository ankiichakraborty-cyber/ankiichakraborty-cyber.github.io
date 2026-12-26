// Turns Talent Match AI into a version that needs no server and no sign-in.
// Usage: node talentmatch-static.mjs <repository folder>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
process.chdir(process.argv[2]);

const edit = (file, changes) => {
  let text = readFileSync(file, 'utf8');
  for (const [from, to] of changes) {
    if (text.split(from).length !== 2) throw new Error(`${file}: expected once: ${from.slice(0, 60)}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(file, text);
};
const between = (file, start, end) => {
  const text = readFileSync(file, 'utf8'), a = text.indexOf(start), b = text.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`${file}: ${start} not found`);
  return text.slice(a, b + end.length);
};

const page = 'app/page.tsx', work = 'app/workspace.tsx';
edit(page, [
  ['import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "./chatgpt-auth";\n', ''],
  ['export const dynamic = "force-dynamic";\n', ''],
  ['export default async function', 'export default function'],
  ['  const user = await getChatGPTUser();\n', ''],
  [between(page, '{user ? ', 'Sign in with ChatGPT</a>}'), ''],
  ['<Workspace signedIn={Boolean(user)} />', '<Workspace />'],
  ['validates inputs through a secure server endpoint, runs a deterministic NLP matching engine, and saves user-owned reports only after sign-in.', 'checks the inputs and runs a deterministic NLP matching engine. This version runs entirely on your device, so your resume is never uploaded.'],
  ['<span>Secure API</span>', '<span>Input checks</span>'],
  ['<span>D1 History</span>', '<span>Match report</span>'],
  ['TypeScript, React, NLP and Cloudflare D1', 'TypeScript, React and NLP'],
]);
edit(work, [
  ['import type { AnalysisReport } from "@/lib/analysis";', `import { analyzeResume, type AnalysisReport } from "@/lib/analysis";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

const KEY = "talentmatch-history";
const readHistory = (): HistoryRow[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
const SAMPLE_RESUME = \`Sample Candidate
Junior software engineer with 1 year of experience building web applications. Developed a task manager with React, JavaScript, Node.js and MongoDB, and built REST API endpoints with input validation. Implemented a Python project that classifies images with OpenCV and TensorFlow. Uses Git and GitHub every day and works in an Agile team. Bachelor degree in Computer Science.\`;
const SAMPLE_JOB = \`Junior Full Stack Developer
We need 1 year of experience building products with React, TypeScript and Node.js. You will design REST API services, work with PostgreSQL and MongoDB, write automated testing, and ship with Docker and CI/CD. Python and machine learning projects are a plus. We work in an Agile team and use Git.\`;`],
  ['const data = new Uint8Array(', 'pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;\n    const data = new Uint8Array('],
  ['getDocument({ data, disableWorker: true })', 'getDocument({ data })'],
  ['export default function Workspace({ signedIn }: { signedIn: boolean })', 'export default function Workspace()'],
  [between(work, 'useEffect(() => { if (signedIn)', '[signedIn, report]);'), 'useEffect(() => { setHistory(readHistory()); }, []);'],
  [between(work, 'const response=await fetch("/api/analyze"', 'setReport(data.report);'), `const next=analyzeResume(resumeText.slice(0,60000),jd.slice(0,30000));setReport(next);
    const row:HistoryRow={id:String(Date.now()),fileName:file?.name??"Pasted resume",jobTitle:jd.split(/\\n|\\.|:/)[0].trim().slice(0,80)||"Target role",overallScore:next.overallScore,matchedSkills:next.matchedSkills,missingSkills:next.missingSkills,createdAt:new Date().toISOString()};
    const rows=[row,...history].slice(0,20);setHistory(rows);try{localStorage.setItem(KEY,JSON.stringify(rows))}catch{}`],
  ['<label className="dropzone">', '<label className="dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();chooseFile(e.dataTransfer.files[0]??null)}}>'],
  ['<details><summary>Paste resume text instead', '<details open={!file&&Boolean(resumeText)}><summary>Paste resume text instead'],
  ['Raw resume text is not saved.', 'Your resume stays on this device.'],
  ['{signedIn?"This report will be saved to your private history.":"Sign in to save reports; analysis works without an account."}', 'No account needed. Scores are kept only in this browser.'],
  ['<Button size="lg" onClick={analyze}', '<span style={{display:"flex",gap:12,flexWrap:"wrap"}}><Button size="lg" variant="outline" style={{background:"#fff",color:"#07345f",border:"1px solid #07345f",boxShadow:"none"}} onClick={()=>{setFile(null);setError("");setResumeText(SAMPLE_RESUME);setJd(SAMPLE_JOB)}}>Fill in a sample</Button><Button size="lg" onClick={analyze}'],
  ['"Generate match report"}</Button>', '"Generate match report"}</Button></span>'],
  [between(work, '{!signedIn?', 'Sign in with ChatGPT</a></div>:'), '{'],
]);
mkdirSync('static', { recursive: true });
writeFileSync('static/main.tsx', `import { createRoot } from "react-dom/client";
import "../app/globals.css";
import "./static.css";
import Home from "../app/page";
if (self !== top) document.documentElement.classList.add("embedded");
createRoot(document.getElementById("root")!).render(<Home />);
`);
writeFileSync('static/static.css', `[data-slot=progress-indicator]{background:var(--teal)}
.intro>*{min-width:0}
@media(max-width:420px){.intro h1{font-size:34px;letter-spacing:-1.5px}}
/* Inside the portfolio, show the tool first. */
.embedded .intro{display:none}.embedded .workspace{margin-top:24px}
`);
writeFileSync('index.html', `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Talent Match AI</title>
<link rel="icon" href="/favicon.svg">
</head>
<body>
<div id="root"></div>
<script type="module" src="/static/main.tsx"></script>
</body>
</html>
`);
writeFileSync('vite.static.mjs', `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/postcss";
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": process.cwd() } },
  css: { postcss: { plugins: [tailwind()] } },
});
`);
writeFileSync('package.json', JSON.stringify({ name: 'talentmatch-static', private: true, type: 'module' }));
