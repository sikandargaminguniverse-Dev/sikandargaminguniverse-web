#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderReport, statusFor } from "./audit-listings.mjs";
export async function summarize(directory, options = {}) {
  const reports = [],
    missing = [];
  for (const bot of ["offers", "free", "site"]) {
    try {
      const report = JSON.parse(await readFile(join(directory, bot + ".json"), "utf8"));
      if (
        report.bot !== bot ||
        !["ok", "issues", "incomplete", "warnings"].includes(report.status) ||
        !Array.isArray(report.findings) ||
        !Array.isArray(report.attempts) ||
        !report.summary ||
        !Array.isArray(report.limitations)
      )
        throw new Error("Invalid report");
      report.status = statusFor(report.findings);
      reports.push(report);
    } catch {
      missing.push(bot);
    }
  }
  const collectionResult = options.collectionResult || "not-run-here";
  const checksResult = options.checksResult || "not-run-here";
  const ok =
    !missing.length &&
    reports.every((report) => report.status === "ok") &&
    collectionResult === "success" &&
    checksResult === "success";
  const header =
    `<!-- sgu-listing-audit-report -->\n# Daily listing checks: ${ok ? "no detected problems" : "attention needed"}\n\n` +
    `Collection job: **${collectionResult}**. Checking jobs (including tests): **${checksResult}**.\n\n` +
    (options.runUrl
      ? `Full logs and uncapped JSON reports: ${options.runUrl}\n\n`
      : "This is a local check, not a production workflow result.\n\n") +
    (missing.length
      ? `**Missing/invalid reports:** ${missing.join(", ")}. A cancelled, timed-out, or failed bot is never an all-clear.\n\n`
      : "");
  const body =
    header +
    reports.map((report) => renderReport(report, 20).replace(/^# /, "## ")).join("\n---\n\n");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "summary.md"), body);
  await writeFile(
    join(directory, "summary.json"),
    JSON.stringify(
      {
        ok,
        missing,
        collectionResult,
        checksResult,
        statuses: Object.fromEntries(reports.map((report) => [report.bot, report.status])),
      },
      null,
      2
    ) + "\n"
  );
  return { ok, body };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  summarize(resolve(".listing-audit/reports"), {
    collectionResult: process.env.COLLECTION_RESULT,
    checksResult: process.env.CHECKS_RESULT,
    runUrl: process.env.AUDIT_RUN_URL,
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
