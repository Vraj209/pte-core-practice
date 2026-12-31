import { ArrowUpRight } from "@phosphor-icons/react";
import { emailTotal, type EmailResult } from "@/lib/email-score";
import type { Question } from "@/lib/practice";
import { summaryMax, summaryTotal, type SummaryResult } from "@/lib/summary-score";
import styles from "./email-report.module.css";

const guide =
  "https://www.pearsonpte.com/content/dam/ELL/pte/pearsonpte/pdfs/PTE-Core-Score-Guide-2026.pdf#page=";
const status = { met: "Met", partial: "Partial", missing: "Missing" };

type ReportProps<T> = { result: T; q: Question };

export function EmailReport(props: ReportProps<EmailResult>) {
  return <WritingReport {...props} />;
}

export function SummaryReport(props: ReportProps<SummaryResult>) {
  return <WritingReport {...props} />;
}

function WritingReport({ result, q }: ReportProps<EmailResult | SummaryResult>) {
  const summary = "kind" in result;
  const title = summary ? "Summary feedback" : "Email feedback";
  const page = summary ? (result.kind === "spokenSummary" ? 36 : 31) : 32;
  const { assessment, form } = result;
  const stopped = !assessment || assessment.content.score === 0;
  const criteria: Record<string, EmailResult["form"]> = assessment
    ? { Content: assessment.content }
    : { Form: form };
  if (!stopped) {
    if ("conventions" in assessment) criteria["Email conventions"] = assessment.conventions;
    criteria.Form = form;
    if ("organization" in assessment) criteria.Organization = assessment.organization;
    criteria.Vocabulary = assessment.vocabulary;
    criteria.Grammar = assessment.grammar;
    if ("spelling" in assessment) criteria.Spelling = assessment.spelling;
  }

  return (
    <section
      className={styles.report}
      aria-label={title}
      data-email-report={summary ? undefined : true}
      data-summary-report={summary ? true : undefined}
    >
      <div className={styles.intro}>
        <div className={styles.heading} role="status">
          <h3>{assessment ? "AI feedback" : title}</h3>
          <span className={styles.total}>
            Practice estimate{" "}
            <b>
              {summary ? summaryTotal(result) : emailTotal(result)}
              <span>/{summary ? summaryMax(result.kind) : 15}</span>
            </b>
          </span>
        </div>
        {stopped && <p>A zero for {assessment ? "Content" : "Form"} ends scoring for this response.</p>}
        {assessment && (
          <p>
            <b>Next step</b> {assessment.nextStep}
          </p>
        )}
      </div>
      <dl className={styles.criteria}>
        {Object.entries(criteria).map(([label, trait]) => (
          <div key={label}>
            <dt>
              {label}{" "}
              <b>
                {trait.score}/{!summary && label === "Content" ? 3 : 2}
              </b>
            </dt>
            <dd>{trait.feedback}</dd>
          </div>
        ))}
      </dl>
      {!stopped && "coverage" in assessment && (
        <details className={styles.coverage} open={assessment.coverage.some((item) => item !== "met")}>
          <summary>
            Prompt points covered · {assessment.coverage.filter((item) => item === "met").length} of{" "}
            {assessment.coverage.length}
          </summary>
          <ul>
            {q.points?.map((point, i) => (
              <li key={point}>
                <b data-coverage={assessment.coverage[i]}>{status[assessment.coverage[i]]}</b>
                {point}
              </li>
            ))}
          </ul>
        </details>
      )}
      <a className={styles.guide} href={guide + page} target="_blank" rel="noopener noreferrer">
        Pearson PTE Core Score Guide <ArrowUpRight aria-hidden weight="bold" />
      </a>
    </section>
  );
}
