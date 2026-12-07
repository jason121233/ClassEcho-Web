import type { Session } from '../types';
import { formatDateTime, formatDuration, formatSize, safeFileName } from './util';

/** 与 Android 版一致的 Markdown 结构，另加课堂问答，方便直接贴进笔记软件。 */
export function buildMarkdown(session: Session): string {
  const lines: string[] = [];
  lines.push(`# ${session.courseName}`, '');
  lines.push(`- 开始时间：${formatDateTime(session.startedAt)}`);
  lines.push(`- 时长：${formatDuration(session.durationMs)}`);
  lines.push(`- 实时稿：${session.rowCount} 句，${session.rows.reduce((n, r) => n + r.text.length, 0)} 字`);
  if (session.refinedText) lines.push(`- 精修稿：${session.refinedText.length} 字`);
  if (session.audioSize) lines.push(`- 录音：${formatSize(session.audioSize)}`);
  lines.push(`- 识别：${session.config.asrLabel}`);
  lines.push('');

  const summary = session.summary;
  if (summary) {
    lines.push('## 课程总结', '');
    if (summary.title) lines.push(`**${summary.title}**`, '');
    if (summary.outline.length) {
      lines.push('### 大纲');
      summary.outline.forEach((item) => lines.push(`- ${item}`));
      lines.push('');
    }
    if (summary.keyPoints.length) {
      lines.push('### 关键结论');
      summary.keyPoints.forEach((k) => lines.push(`- ${k.timestamp ? `${k.timestamp} ` : ''}${k.point}`));
      lines.push('');
    }
    if (summary.formulas.length) {
      lines.push('### 公式');
      summary.formulas.forEach((item) => lines.push(`- ${item}`));
      lines.push('');
    }
    if (summary.assignments.length) {
      lines.push('### 作业 / 考试范围');
      summary.assignments.forEach((item) => lines.push(`- ${item}`));
      lines.push('');
    }
    if (summary.questionsAsked.length) {
      lines.push('### 老师提问');
      summary.questionsAsked.forEach((item) => lines.push(`- ${item}`));
      lines.push('');
    }
    if (summary.unclear.length) {
      lines.push('### 未确认内容');
      summary.unclear.forEach((item) => lines.push(`- ${item}`));
      lines.push('');
    }
  }

  if (session.qa.length) {
    lines.push('## 课堂问答', '');
    session.qa.forEach((qa) => {
      lines.push(`**Q：${qa.question}**`, '');
      lines.push(`A：${qa.answer}`, '');
    });
  }

  lines.push(`## ${session.refinedText ? '精修稿' : '实时稿'}`, '');
  if (session.refinedText) {
    lines.push(session.refinedText);
  } else if (session.rows.length) {
    session.rows.forEach((row) => lines.push(row.text));
  } else {
    lines.push('（没有转写内容）');
  }
  lines.push('');
  return lines.join('\n');
}

export function markdownFileName(session: Session): string {
  return `课堂_${safeFileName(session.courseName)}.md`;
}
