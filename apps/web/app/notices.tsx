import Link from "next/link";

import { accessEndsSoon, accountOf, reconnects } from "./channels";
import { useOrganizations } from "./organizations";
import { formatTime, schedulerWarning } from "./publishing";
import { ErrorText } from "./ui";
import { useWork } from "./work";

/** What a person should know before trusting the lists below it. */
export function Notices() {
  const { organization, failed, schedule, drafts, records, tags, searchProblem, now } = useWork();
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
      {schedule?.list.channels.map((channel) => {
        const ends = accessEndsSoon(channel, now);
        return (
          ends && (
            <div key={channel.id} className="notice" role="alert">
              <p>
                Postwhere’s access to {accountOf(channel)}{" "}
                {Date.parse(ends) <= now.getTime() ? "ended" : "ends"} {formatTime(ends)}. Posts
                after that fail until an owner or admin{" "}
                <Link href={`/orgs/${organization.id}?settings#channels`}>
                  {reconnects(channel)}
                </Link>
                .
              </p>
            </div>
          )
        );
      })}
      <ErrorText error={problem} />
      {[drafts.problem, records.problem, tags.problem, searchProblem].map(
        (problem) => problem && <ErrorText key={problem} error={problem} />,
      )}
    </>
  );
}
