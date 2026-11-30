import { Injectable, StreamableFile } from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import type { SessionUser } from "../auth/session";
import { notFound } from "../cases/domain-error";
import { manilaDate } from "../sla/business-time";
import { DataAccessRepository } from "./data-access.repository";
import { buildDataAccessExport } from "./data-access-file";

/**
 * A data subject's access request (PRD CMP-004), for Compliance: one applicant's records as a
 * JSON file (built by `buildDataAccessExport`). The audit entry (who, for whom, how many
 * cases, the file name) commits before the file is handed out, so a request the log cannot
 * record is refused (500), never served unrecorded. An unknown applicant is 404 and is not
 * recorded. The file is named for the Manila business date, like everything else Compliance
 * sees.
 */
@Injectable()
export class DataAccessService {
  constructor(
    private readonly repo: DataAccessRepository,
    private readonly audit: AuditService,
  ) {}

  async export(user: SessionUser, applicantId: string, now = new Date()): Promise<StreamableFile> {
    const read = await this.repo.read(applicantId);
    if (!read) throw notFound("applicant");
    const file = buildDataAccessExport(read.applicant, read.holdings, now);
    const fileName = `data-access-${read.applicant.id}-${manilaDate(now)}.json`;
    await this.audit.record({
      actor: user,
      action: "DATA_ACCESS_EXPORTED",
      summary: `Prepared the data access file for applicant ${read.applicant.id} (${file.cases.length} application(s)).`,
      details: { applicantId: read.applicant.id, cases: file.cases.length, fileName },
    });
    return new StreamableFile(Buffer.from(JSON.stringify(file, null, 2), "utf8"), {
      type: "application/json; charset=utf-8",
      disposition: `attachment; filename="${fileName}"`,
    });
  }
}
