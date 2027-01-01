import { useOrganizations } from "./organizations";
import { schedulerWarning } from "./publishing";
import { ErrorText } from "./ui";
import { useWork } from "./work";

/** What a person should know before trusting the lists below it. */
export function Notices() {
  const { organization, failed, schedule, drafts, records, tags, searchProblem } = useWork();
  const { scheduler, problem } = useOrganizations();
  const warning =
    scheduler &&
    (scheduler.kind === "answered"
      ? schedulerWarning(scheduler.value)
      : "Postwhere could not check its scheduler, so it cannot say whether scheduled publications are going out.");
  return (
    <>
      {warning && (
        <div className="notice" role="alert">
          <p>{warning}</p>
        </div>
      )}
      {failed && (
        <div className="notice" role="alert">
          <p>
            {schedule
              ? `${organization.name}’s posts could not be loaded again, so this may be out of date.`
              : `${organization.name}’s posts could not be loaded.`}
          </p>
        </div>
      )}
      <ErrorText error={problem} />
      {[drafts.problem, records.problem, tags.problem, searchProblem].map(
        (problem) => problem && <ErrorText key={problem} error={problem} />,
      )}
    </>
  );
}
