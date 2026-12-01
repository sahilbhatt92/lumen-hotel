declare module "operations/OperationsDesk" {
  import type { ComponentType } from "react";
  import type { StaffProfile } from "@lumen/auth/staff";
  import type { DeskSection } from "@lumen/domain";

  export interface OperationsDeskProps {
    section: DeskSection;
    focusId?: string | null;
    session: {
      token: string;
      staff: StaffProfile;
    };
  }

  const Desk: ComponentType<OperationsDeskProps>;
  export default Desk;
}
