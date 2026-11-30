import "reflect-metadata";
import { Role } from "@loan/core";
import { type ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { JwtService } from "@nestjs/jwt";
import { Public, Roles } from "../src/auth/auth.decorators";
import { SessionGuard } from "../src/auth/session.guard";
import type { StaffRepository } from "../src/auth/staff.repository";

/**
 * The session guard fails closed on roles (AGENTS.md §2.1): a handler with no @Roles, an empty
 * @Roles(), or a list without the caller's role is refused with 403; only a listed role passes.
 * The caller here is a signed-in loan officer. Backs ACCEPTANCE R-11.
 */
const guard = new SessionGuard(
  new Reflector(),
  { verifyAsync: async () => ({ sub: "STF-PAOLO" }) } as unknown as JwtService,
  {
    findById: async () => ({ id: "STF-PAOLO", fullName: "Paolo Tan", role: Role.LoanOfficer }),
  } as unknown as StaffRepository,
);

/** A request to `handler` with a session cookie, as Nest's ExecutionContext presents it. */
function contextFor(handler: () => void): ExecutionContext {
  class Controller {}
  return {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({
      getRequest: () => ({ headers: {}, cookies: { session: "a-session-token" } }),
    }),
  } as unknown as ExecutionContext;
}

/** A handler function carrying the metadata the given decorators would set on a method. */
function handlerWith(...decorators: MethodDecorator[]): () => void {
  const target = { handle() {} };
  const descriptor = Object.getOwnPropertyDescriptor(target, "handle") as PropertyDescriptor;
  for (const d of decorators) d(target, "handle", descriptor);
  return target.handle;
}

/** Assert the guard refuses `handler` with 403 FORBIDDEN_ROLE (and nothing else). */
async function expectRoleRefused(handler: () => void): Promise<void> {
  let caught: unknown = null;
  try {
    await guard.canActivate(contextFor(handler));
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(ForbiddenException);
  expect((caught as ForbiddenException).getStatus()).toBe(403);
  expect((caught as ForbiddenException).getResponse()).toMatchObject({ code: "FORBIDDEN_ROLE" });
}

describe("SessionGuard refuses a role it was not told to allow (fails closed)", () => {
  it("a handler with no @Roles is refused with 403 FORBIDDEN_ROLE", async () => {
    await expectRoleRefused(handlerWith());
  });

  it("an empty @Roles() is refused with 403 FORBIDDEN_ROLE", async () => {
    await expectRoleRefused(handlerWith(Roles()));
  });

  it("a @Roles list without the caller's role is refused with 403 FORBIDDEN_ROLE", async () => {
    await expectRoleRefused(handlerWith(Roles(Role.Approver, Role.Admin)));
  });

  it("a @Roles list with the caller's role passes", async () => {
    await expect(
      guard.canActivate(contextFor(handlerWith(Roles(Role.Approver, Role.LoanOfficer)))),
    ).resolves.toBe(true);
  });

  it("@Public skips the role check (the one deliberate way past it)", async () => {
    await expect(guard.canActivate(contextFor(handlerWith(Public())))).resolves.toBe(true);
  });
});
