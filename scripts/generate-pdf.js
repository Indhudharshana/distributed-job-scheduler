import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const markdownPath = path.resolve(process.cwd(), 'FINAL_PROJECT_REPORT.md');
const htmlPath = path.resolve(process.cwd(), 'FINAL_PROJECT_REPORT.html');
const pdfPath = path.resolve(process.cwd(), 'FINAL_PROJECT_REPORT.pdf');

const markdown = fs.readFileSync(markdownPath, 'utf8');

function simpleMarkdownToHtml(md) {
  const lines = md.split('\n');
  const htmlLines = [];
  let inCodeBlock = false;
  let codeBlockLang = '';
  let inTable = false;
  let tableHeaderParsed = false;
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Code blocks
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        htmlLines.push('</code></pre>');
        inCodeBlock = false;
      } else {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        if (inTable) { htmlLines.push('</tbody></table>'); inTable = false; tableHeaderParsed = false; }
        codeBlockLang = line.slice(3).trim();
        htmlLines.push(`<pre class="code-block language-${codeBlockLang}"><code class="language-${codeBlockLang}">`);
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      htmlLines.push(escapeHtml(line));
      continue;
    }

    // Tables
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const cells = line.split('|').slice(1, -1).map(c => c.trim());
      
      // Separator row
      if (cells.every(c => /^:?-+:?$/.test(c))) {
        tableHeaderParsed = true;
        continue;
      }

      if (!inTable) {
        if (inList) { htmlLines.push('</ul>'); inList = false; }
        htmlLines.push('<table class="data-table">');
        htmlLines.push('<thead><tr>');
        for (const cell of cells) {
          htmlLines.push(`<th>${formatInline(cell)}</th>`);
        }
        htmlLines.push('</tr></thead><tbody>');
        inTable = true;
        continue;
      } else {
        htmlLines.push('<tr>');
        for (const cell of cells) {
          htmlLines.push(`<td>${formatInline(cell)}</td>`);
        }
        htmlLines.push('</tr>');
        continue;
      }
    } else if (inTable) {
      htmlLines.push('</tbody></table>');
      inTable = false;
      tableHeaderParsed = false;
    }

    // Lists
    if (line.startsWith('- ') || line.startsWith('* ')) {
      if (!inList) {
        htmlLines.push('<ul>');
        inList = true;
      }
      htmlLines.push(`<li>${formatInline(line.slice(2))}</li>`);
      continue;
    } else if (/^\d+\.\s/.test(line)) {
      if (!inList) {
        htmlLines.push('<ol>');
        inList = true;
      }
      const text = line.replace(/^\d+\.\s/, '');
      htmlLines.push(`<li>${formatInline(text)}</li>`);
      continue;
    } else if (inList && line.trim() === '') {
      htmlLines.push(inList ? '</ul>' : '</ol>');
      inList = false;
    }

    // Headers
    if (line.startsWith('# ')) {
      htmlLines.push(`<div class="cover-header"><h1 class="doc-title">${formatInline(line.slice(2))}</h1>`);
      continue;
    }
    if (line.startsWith('## ')) {
      if (htmlLines.some(l => l.includes('cover-header')) && !htmlLines.some(l => l.includes('</div><!-- end cover -->'))) {
        htmlLines.push(`<h2 class="doc-subtitle">${formatInline(line.slice(3))}</h2></div><!-- end cover -->`);
      } else {
        htmlLines.push(`<h2 class="section-title">${formatInline(line.slice(3))}</h2>`);
      }
      continue;
    }
    if (line.startsWith('### ')) {
      htmlLines.push(`<h3 class="subsection-title">${formatInline(line.slice(4))}</h3>`);
      continue;
    }
    if (line.startsWith('#### ')) {
      htmlLines.push(`<h4 class="sub-subsection-title">${formatInline(line.slice(5))}</h4>`);
      continue;
    }

    // Horizontal Rule
    if (line.trim() === '---') {
      htmlLines.push('<hr class="section-divider"/>');
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      continue;
    }

    // Paragraph
    htmlLines.push(`<p>${formatInline(line)}</p>`);
  }

  if (inCodeBlock) htmlLines.push('</code></pre>');
  if (inTable) htmlLines.push('</tbody></table>');
  if (inList) htmlLines.push('</ul>');

  return htmlLines.join('\n');
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatInline(str) {
  // LaTeX display math
  str = str.replace(/\$\$(.*?)\$\$/g, '<div class="math-block"><em>$1</em></div>');
  // LaTeX inline math
  str = str.replace(/\\\((.*?)\\\)/g, '<em>$1</em>');
  str = str.replace(/\$(.*?)\$/g, '<em>$1</em>');
  // Bold
  str = str.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Italic
  str = str.replace(/\*(.*?)\*/g, '<em>$1</em>');
  // Inline code
  str = str.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Links
  str = str.replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2">$1</a>');
  return str;
}

const htmlBody = simpleMarkdownToHtml(markdown);

const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>DISTRIBUTED JOB SCHEDULER - Final Engineering Project Report</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 18mm 14mm 18mm 14mm;
      @top-center {
        content: "Distributed Job Scheduler — Production Project Report";
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 8pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Page " counter(page);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 8pt;
        color: #64748b;
      }
    }
    *, *:before, *:after {
      box-sizing: border-box;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 10pt;
      line-height: 1.5;
      color: #1e293b;
      margin: 0;
      padding: 0;
      background: #ffffff;
    }
    .cover-header {
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
      color: #ffffff;
      padding: 32px 24px;
      border-radius: 8px;
      margin-bottom: 24px;
    }
    h1.doc-title {
      font-size: 24pt;
      font-weight: 800;
      color: #ffffff;
      margin: 0 0 8px 0;
      letter-spacing: -0.5px;
      text-transform: uppercase;
    }
    h2.doc-subtitle {
      font-size: 13pt;
      font-weight: 400;
      color: #93c5fd;
      margin: 0;
    }
    h2.section-title {
      font-size: 14pt;
      font-weight: 700;
      color: #0f172a;
      border-bottom: 2px solid #2563eb;
      padding-bottom: 4px;
      margin-top: 24pt;
      margin-bottom: 10pt;
      page-break-after: avoid;
    }
    h3.subsection-title {
      font-size: 11.5pt;
      font-weight: 600;
      color: #1e3a8a;
      margin-top: 14pt;
      margin-bottom: 6pt;
      page-break-after: avoid;
    }
    h4.sub-subsection-title {
      font-size: 10.5pt;
      font-weight: 600;
      color: #334155;
      margin-top: 10pt;
      margin-bottom: 4pt;
      page-break-after: avoid;
    }
    p {
      margin-top: 0;
      margin-bottom: 8pt;
      text-align: justify;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8pt;
      margin-bottom: 12pt;
      font-size: 8.5pt;
      page-break-inside: auto;
    }
    tr {
      page-break-inside: avoid;
      page-break-after: auto;
    }
    thead {
      display: table-header-group;
    }
    th {
      background-color: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid #cbd5e1;
    }
    td {
      padding: 5px 8px;
      border: 1px solid #e2e8f0;
      vertical-align: top;
    }
    tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    pre.code-block {
      background-color: #0f172a;
      color: #f8fafc;
      padding: 10px 12px;
      border-radius: 6px;
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace;
      font-size: 7.5pt;
      line-height: 1.35;
      overflow-x: auto;
      margin-top: 6pt;
      margin-bottom: 10pt;
      page-break-inside: avoid;
    }
    code {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace;
      font-size: 8.5pt;
      background-color: #f1f5f9;
      color: #0f172a;
      padding: 1px 4px;
      border-radius: 3px;
    }
    pre.code-block code {
      background-color: transparent;
      color: inherit;
      padding: 0;
    }
    ul, ol {
      margin-top: 0;
      margin-bottom: 8pt;
      padding-left: 20px;
    }
    li {
      margin-bottom: 3pt;
    }
    hr.section-divider {
      border: 0;
      height: 1px;
      background: #e2e8f0;
      margin: 16pt 0;
    }
    a {
      color: #2563eb;
      text-decoration: none;
    }
    .math-block {
      text-align: center;
      margin: 6pt 0;
      font-style: italic;
      color: #1e3a8a;
    }
  </style>
</head>
<body>
  ${htmlBody}
</body>
</html>`;

fs.writeFileSync(htmlPath, fullHtml, 'utf8');
console.log(`Generated HTML at: ${htmlPath}`);

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browserExe = fs.existsSync(chromePath) ? chromePath : edgePath;

console.log(`Using Browser: ${browserExe}`);

try {
  const cmd = `"${browserExe}" --headless --disable-gpu --run-all-compositor-stages-before-draw --print-to-pdf="${pdfPath}" --print-to-pdf-no-header "${htmlPath}"`;
  execSync(cmd, { stdio: 'inherit' });
  console.log(`Successfully generated PDF report at: ${pdfPath}`);
} catch (error) {
  console.error('Failed to generate PDF via browser:', error);
  process.exit(1);
}
