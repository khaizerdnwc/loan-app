import { Role } from "@loan/core";
import { Controller, Get, Header, Param, type StreamableFile } from "@nestjs/common";
import { ApiProperty, ApiTags } from "@nestjs/swagger";
import { Matches } from "class-validator";
import { CurrentUser, Roles } from "../auth/auth.decorators";
import type { SessionUser } from "../auth/session";
import { DataAccessService } from "./data-access.service";

export class ApplicantIdParamDto {
  @ApiProperty({ example: "APL-MARIA" })
  @Matches(/^[A-Za-z0-9-]{1,40}$/, { message: "Enter an applicant id such as APL-MARIA." })
  id!: string;
}

/**
 * A data subject's access request (PRD CMP-004): Compliance handles privacy requests, so only
 * Compliance may take an applicant's data access file; every other role is 403.
 */
@ApiTags("compliance")
@Controller("compliance/applicants")
export class DataAccessController {
  constructor(private readonly access: DataAccessService) {}

  /** Everything lending holds on one applicant, as a JSON file; the request is audited. */
  @Get(":id/data-access")
  @Roles(Role.Compliance)
  @Header("Cache-Control", "no-store")
  dataAccess(
    @CurrentUser() user: SessionUser,
    @Param() p: ApplicantIdParamDto,
  ): Promise<StreamableFile> {
    return this.access.export(user, p.id);
  }
}
