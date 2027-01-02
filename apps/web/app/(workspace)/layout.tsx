import type { ReactNode } from "react";

import { Workspace } from "../workspace";

/** Stays mounted from page to page, so moving around loses nothing. */
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Workspace>{children}</Workspace>;
}
