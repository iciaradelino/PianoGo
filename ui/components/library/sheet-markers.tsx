import {
  difficulties,
  type Difficulty,
  type PracticeStatus,
} from "@/lib/library/model";

/** Signal-style bars: one for Beginner, two for Intermediate, three for Advanced. */
export function DifficultyBars({ difficulty }: { difficulty: Difficulty }) {
  const level = difficulties.indexOf(difficulty) + 1;
  return (
    <span aria-hidden="true" className="difficulty-bars" data-level={level}>
      {[1, 2, 3].map((bar) => (
        <span data-on={bar <= level} key={bar} />
      ))}
    </span>
  );
}

/** An empty, half-filled or ticked circle, like a progress pie. */
export function StatusIcon({ status }: { status: PracticeStatus }) {
  return (
    <svg
      aria-hidden="true"
      className="status-icon"
      data-status={status}
      fill="none"
      height="14"
      viewBox="0 0 14 14"
      width="14"
    >
      <circle cx="7" cy="7" r="5.75" stroke="currentColor" strokeWidth="1.5" />
      {status === "In progress" ? (
        <path d="M7 3.25a3.75 3.75 0 0 1 0 7.5z" fill="currentColor" />
      ) : null}
      {status === "Completed" ? (
        <>
          <circle cx="7" cy="7" r="5.75" fill="currentColor" />
          <path
            d="m4.6 7.1 1.7 1.7 3.1-3.3"
            stroke="var(--app-surface)"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
          />
        </>
      ) : null}
    </svg>
  );
}
