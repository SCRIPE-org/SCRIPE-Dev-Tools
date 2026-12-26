import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { scanBackendModule } from "../src/commands/arch-check-scanner.js";

function scanBe027(controllerSource: string) {
  const root = mkdtempSync(join(tmpdir(), "scripe-be027-"));
  const modulesDir = join(root, "src", "Modules");
  const modDir = join(modulesDir, "Orders");
  const controllersDir = join(root, "src", "Host", "API", "Controllers", "Orders");

  try {
    mkdirSync(join(modDir, "Orders.Domain", "Entities"), { recursive: true });
    mkdirSync(join(modDir, "Orders.Application", "Commands"), { recursive: true });
    mkdirSync(join(modDir, "Orders.Application", "DTOs"), { recursive: true });
    mkdirSync(join(modDir, "Orders.Infrastructure", "Persistence"), { recursive: true });
    mkdirSync(controllersDir, { recursive: true });
    writeFileSync(join(controllersDir, "OrdersController.cs"), controllerSource, "utf-8");

    return scanBackendModule(modulesDir, "Orders", "standard", root).filter((v) =>
      v.rule.startsWith("BE-027")
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("arch-check-scanner: BE-027 Controller Pagination Guard", () => {
  it("GREEN: accepts PaginationBounds.Normalize and PaginationBounds.NormalizePageSize variants", () => {
    const violations = scanBe027(`
namespace API.Controllers.Orders;
public sealed class OrdersController : ControllerBase
{
    [HttpGet("normalize")]
    public IActionResult ListNormalized(int page = 1, int pageSize = 20)
    {
        PaginationBounds.Normalize(ref page, ref pageSize);
        return Ok();
    }

    [HttpGet("normalize-max")]
    public IActionResult ListNormalizedMax(int page = 1, int pageSize = 20)
    {
        Core.Application.Common.PaginationBounds.Normalize(ref page, ref pageSize, 50);
        return Ok();
    }

    [HttpGet("normalize-named-reversed")]
    public IActionResult ListNormalizedNamed(int page = 1, int pageSize = 20)
    {
        PaginationBounds.Normalize(pageSize: ref pageSize, page: ref page);
        return Ok();
    }

    [HttpGet("normalize-pagesize")]
    public IActionResult ListNormalizedPageSize(int page = 1, int pageSize = 20)
    {
        pageSize = PaginationBounds.NormalizePageSize(pageSize);
        return Ok();
    }

    [HttpGet("normalize-pagesize-named")]
    public IActionResult ListNormalizedPageSizeNamed(int page = 1, int pageSize = 20)
    {
        pageSize = Core.Application.Common.PaginationBounds.NormalizePageSize(pageSize: pageSize, maxPageSize: 50);
        return Ok();
    }

    [HttpGet("legacy-clamp")]
    public IActionResult ListLegacyClamp(int page = 1, int pageSize = 20)
    {
        pageSize = Math.Clamp(pageSize, 1, 100);
        return Ok();
    }
}
`);
    expect(violations).toEqual([]);
  });

  it("RED: flags unguarded, commented-out, wrong-variable, and cross-action PaginationBounds usages", () => {
    const violations = scanBe027(`
namespace API.Controllers.Orders;
public sealed class OrdersController : ControllerBase
{
    [HttpGet("unguarded")]
    public IActionResult Unguarded(int page = 1, int pageSize = 20)
    {
        return Ok(pageSize);
    }

    [HttpGet("commented-out")]
    public IActionResult CommentedOut(int page = 1, int pageSize = 20)
    {
        // PaginationBounds.NormalizePageSize(pageSize);
        /* PaginationBounds.Normalize(ref page, ref pageSize); */
        return Ok(pageSize);
    }

    [HttpGet("wrong-var-pagesize")]
    public IActionResult WrongVarPageSize(int page = 1, int pageSize = 20)
    {
        var other = PaginationBounds.NormalizePageSize(limit);
        return Ok(other + pageSize);
    }

    [HttpGet("wrong-var-normalize")]
    public IActionResult WrongVarNormalize(int page = 1, int pageSize = 20)
    {
        PaginationBounds.Normalize(ref page, ref otherSize);
        return Ok(pageSize);
    }

    [HttpGet("guarded-neighbor")]
    public IActionResult GuardedNeighbor(int page = 1, int pageSize = 20)
    {
        PaginationBounds.Normalize(ref page, ref pageSize);
        return Ok();
    }
}
`);
    expect(violations).toHaveLength(4);
    expect(violations.every((v) => v.severity === "warning" && v.rule === "BE-027: Controller Pagination Guard")).toBe(true);
    expect(violations.map((v) => v.fix).every((f) => f?.includes("PaginationBounds.Normalize"))).toBe(true);
  });
});
