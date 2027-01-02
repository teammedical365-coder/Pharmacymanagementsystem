export type WebsiteSyncPlatformType =
  | "html_php"
  | "wordpress"
  | "nextjs_node"
  | "nextjs_serverless"
  | "react_static_edge"
  | "custom_api";

export interface WebsiteSyncKitFile {
  filename: string;
  language: "php" | "html" | "apache" | "ts" | "tsx" | "js" | "md";
  description: string;
  content: string;
}

export interface WebsiteSyncSetupKit {
  platformType: WebsiteSyncPlatformType;
  label: string;
  summary: string;
  endpointHint: string;
  steps: string[];
  files: WebsiteSyncKitFile[];
}

export const WEBSITE_SYNC_PLATFORM_OPTIONS: Array<{
  value: WebsiteSyncPlatformType;
  label: string;
  shortHint: string;
}> = [
  {
    value: "html_php",
    label: "HTML / CSS + PHP (cPanel / Hostinger / GoDaddy)",
    shortHint: "Shared hosting with PHP 8+ and static multi-outlet HTML viewer",
  },
  {
    value: "wordpress",
    label: "WordPress Plugin + [weekly_reports] Shortcode",
    shortHint: "Single-file REST API receiver & multi-outlet page shortcode",
  },
  {
    value: "nextjs_node",
    label: "Next.js App Router (Node.js / VPS Disk)",
    shortHint: "Route handlers writing atomically by outlet into REPORTS_DIR",
  },
  {
    value: "nextjs_serverless",
    label: "Next.js Serverless (Vercel / Netlify + Object Storage)",
    shortHint: "Signed webhook handler wired to R2 / S3 / Blob adapter",
  },
  {
    value: "react_static_edge",
    label: "React SPA / Vite + Cloudflare Worker & R2",
    shortHint: "Edge receiver Worker + multi-outlet React viewer widget",
  },
  {
    value: "custom_api",
    label: "Custom Backend / Webhook Spec (Laravel, Django, Wix/Shopify)",
    shortHint: "Universal multi-outlet webhook signature spec & edge instructions",
  },
];

function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.trim() || "Pharmacy Weekly Compliance Portal";
  return cleaned.replace(/[<>]/g, "");
}

function sanitizeStoreCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return cleaned || "store-main";
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeSingleQuotedPhp(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

function buildNeutralMultiOutletReactViewer(
  manifestUrl: string,
  basePathPrefix: string
): string {
  return `"use client";

import { useEffect, useMemo, useState } from "react";

interface ManifestWeek {
  storeName: string;
  storeCode: string;
  branchName: string;
  outletCode: string;
  isMainOutlet?: boolean;
  weekKey: string;
  fromDate: string;
  toDate: string;
  publishedAt: string;
  billingMode: string;
  inventoryFile: string;
  billingFile: string;
  inventoryRows: number;
  billingRows: number;
  inventorySha256: string;
  billingSha256: string;
}

interface ManifestOutletGroup {
  outletCode: string;
  branchName: string;
  isMainOutlet?: boolean;
  weeks: ManifestWeek[];
}

interface MultiOutletManifestIndex {
  storeName?: string;
  outlets?: ManifestOutletGroup[];
  weeks?: ManifestWeek[];
}

function parseCsvText(csvText: string): { headers: string[]; rows: string[][] } {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\\r" && next === "\\n") {
      row.push(cell);
      records.push(row);
      row = [];
      cell = "";
      i += 1;
    } else if (ch === "\\n" || ch === "\\r") {
      row.push(cell);
      records.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    records.push(row);
  }

  const nonEmpty = records.filter((r) => r.some((v) => v.trim() !== ""));
  if (nonEmpty.length === 0) {
    return { headers: [], rows: [] };
  }
  return {
    headers: nonEmpty[0] || [],
    rows: nonEmpty.slice(1),
  };
}

export function WeeklyReportsViewer({
  storeName = "Pharmacy Public Reports",
}: {
  storeName?: string;
}) {
  const [outlets, setOutlets] = useState<ManifestOutletGroup[]>([]);
  const [displayTitle, setDisplayTitle] = useState(storeName);
  const [selectedOutletCode, setSelectedOutletCode] = useState("");
  const [selectedWeekKey, setSelectedWeekKey] = useState("");
  const [activeTab, setActiveTab] = useState<"inventory" | "billing">("inventory");
  const [search, setSearch] = useState("");
  const [tableData, setTableData] = useState<{ headers: string[]; rows: string[][] }>({
    headers: [],
    rows: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    fetch("${manifestUrl}", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error("Manifest unavailable");
        return r.json();
      })
      .then((data: MultiOutletManifestIndex) => {
        if (!mounted) return;
        const normalizedOutlets: ManifestOutletGroup[] = Array.isArray(data?.outlets)
          ? data.outlets
          : Array.isArray(data?.weeks) && data.weeks.length > 0
            ? [
                {
                  outletCode: data.weeks[0].outletCode || "main",
                  branchName: data.weeks[0].branchName || "Main Outlet",
                  isMainOutlet: true,
                  weeks: data.weeks,
                },
              ]
            : [];
        setDisplayTitle(data?.storeName || storeName);
        setOutlets(normalizedOutlets);
        if (normalizedOutlets[0]) {
          setSelectedOutletCode(normalizedOutlets[0].outletCode);
          if (normalizedOutlets[0].weeks[0]) {
            setSelectedWeekKey(normalizedOutlets[0].weeks[0].weekKey);
          }
        }
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setError("Weekly compliance reports are not published yet.");
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [storeName]);

  const currentOutlet = useMemo(
    () => outlets.find((o) => o.outletCode === selectedOutletCode) ?? outlets[0] ?? null,
    [outlets, selectedOutletCode]
  );

  const currentWeek = useMemo(() => {
    if (!currentOutlet) return null;
    return (
      currentOutlet.weeks.find((w) => w.weekKey === selectedWeekKey) ??
      currentOutlet.weeks[0] ??
      null
    );
  }, [currentOutlet, selectedWeekKey]);

  useEffect(() => {
    if (!currentOutlet || !currentWeek) return;
    let mounted = true;
    const file = activeTab === "inventory" ? currentWeek.inventoryFile : currentWeek.billingFile;
    fetch(
      \`${basePathPrefix}/\${encodeURIComponent(currentOutlet.outletCode)}/\${encodeURIComponent(currentWeek.weekKey)}/\${encodeURIComponent(file)}\`,
      { cache: "no-store" }
    )
      .then((r) => {
        if (!r.ok) throw new Error("CSV unavailable");
        return r.text();
      })
      .then((csv) => {
        if (!mounted) return;
        setTableData(parseCsvText(csv));
      })
      .catch(() => {
        if (!mounted) return;
        setTableData({ headers: [], rows: [] });
      });
    return () => {
      mounted = false;
    };
  }, [currentOutlet, currentWeek, activeTab]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tableData.rows;
    return tableData.rows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q))
    );
  }, [tableData, search]);

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading weekly reports...</div>;
  }

  if (error || outlets.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
        {error || "No weekly reports published yet."}
      </div>
    );
  }

  const invUrl =
    currentOutlet && currentWeek
      ? \`${basePathPrefix}/\${encodeURIComponent(currentOutlet.outletCode)}/\${encodeURIComponent(currentWeek.weekKey)}/\${encodeURIComponent(currentWeek.inventoryFile)}\`
      : "#";
  const billUrl =
    currentOutlet && currentWeek
      ? \`${basePathPrefix}/\${encodeURIComponent(currentOutlet.outletCode)}/\${encodeURIComponent(currentWeek.weekKey)}/\${encodeURIComponent(currentWeek.billingFile)}\`
      : "#";

  return (
    <section className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{displayTitle}</h1>
          <p className="mt-1 text-xs text-slate-500">
            Weekly Inventory & Anonymized Billing Disclosure · Patient and prescribing doctor details are excluded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Pharmacy Outlet"
            value={currentOutlet?.outletCode ?? ""}
            onChange={(e) => {
              const nextOutlet = outlets.find((o) => o.outletCode === e.target.value);
              setSelectedOutletCode(e.target.value);
              if (nextOutlet && nextOutlet.weeks.length > 0) {
                const keepSameWeek = nextOutlet.weeks.some((w) => w.weekKey === selectedWeekKey);
                if (!keepSameWeek) {
                  setSelectedWeekKey(nextOutlet.weeks[0].weekKey);
                }
              }
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            {outlets.map((o) => (
              <option key={o.outletCode} value={o.outletCode}>
                {o.branchName} ({o.outletCode})
              </option>
            ))}
          </select>

          <select
            aria-label="Select Reporting Week"
            value={currentWeek?.weekKey ?? ""}
            onChange={(e) => setSelectedWeekKey(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            {(currentOutlet?.weeks ?? []).map((w) => (
              <option key={w.weekKey} value={w.weekKey}>
                {w.weekKey} ({w.fromDate} to {w.toDate})
              </option>
            ))}
          </select>

          <a
            href={invUrl}
            download
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Download Inventory CSV
          </a>
          <a
            href={billUrl}
            download
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Download Billing CSV
          </a>
        </div>
      </div>

      {currentWeek ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("inventory")}
              className={\`rounded-lg border px-3 py-1.5 font-semibold \${
                activeTab === "inventory"
                  ? "border-teal-600 bg-teal-600 text-white"
                  : "border-slate-300 bg-white text-slate-700"
              }\`}
            >
              Inventory ({currentWeek.inventoryRows})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("billing")}
              className={\`rounded-lg border px-3 py-1.5 font-semibold \${
                activeTab === "billing"
                  ? "border-teal-600 bg-teal-600 text-white"
                  : "border-slate-300 bg-white text-slate-700"
              }\`}
            >
              Billing ({currentWeek.billingRows})
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] text-slate-500">
              SHA-256:{" "}
              {(activeTab === "inventory"
                ? currentWeek.inventorySha256
                : currentWeek.billingSha256
              ).slice(0, 12)}
              ...
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter rows..."
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
            />
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
            <tr>
              {tableData.headers.map((h, i) => (
                <th key={i} className="px-3 py-2.5 whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={Math.max(1, tableData.headers.length)}
                  className="px-4 py-8 text-center text-slate-500"
                >
                  No matching records found.
                </td>
              </tr>
            ) : (
              filteredRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50">
                  {tableData.headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 whitespace-nowrap text-slate-700">
                      {row[cIdx] ?? ""}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
`;
}

export function buildWebsiteSyncSetupKit(params: {
  platformType: WebsiteSyncPlatformType;
  storeDisplayName: string;
  storeCode: string;
}): WebsiteSyncSetupKit {
  const storeName = sanitizeDisplayName(params.storeDisplayName);
  const storeCode = sanitizeStoreCode(params.storeCode);
  const storeNameHtml = escapeHtmlAttr(storeName);
  const storeNamePhp = escapeSingleQuotedPhp(storeName);
  const storeCodePhp = escapeSingleQuotedPhp(storeCode);

  if (params.platformType === "html_php") {
    const configPhp = `<?php
// Store this file OUTSIDE public_html when possible (e.g. dirname(__DIR__) . '/reports-config.php').
// If kept inside the web root, protect it with an .htaccess "Require all denied" rule.
define('SYNC_SECRET', 'REPLACE_WITH_ROTATED_SECRET');
define('SYNC_STORE_CODE', '${storeCodePhp}');
define('REPORTS_STORAGE_DIR', __DIR__ . '/reports');
`;

    const syncPhp = `<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');

$externalCfg = dirname(__DIR__) . '/reports-config.php';
$localCfg = __DIR__ . '/reports-config.php';
if (is_file($externalCfg)) {
    require_once $externalCfg;
} elseif (is_file($localCfg)) {
    require_once $localCfg;
} else {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Configuration missing']);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}

$rawBody = file_get_contents('php://input');
if ($rawBody === false || strlen($rawBody) > 8 * 1024 * 1024) {
    http_response_code(413);
    echo json_encode(['ok' => false, 'error' => 'Payload too large or unreadable']);
    exit;
}

$tsHeader = $_SERVER['HTTP_X_SYNC_TIMESTAMP'] ?? '';
$sigHeader = $_SERVER['HTTP_X_SYNC_SIGNATURE'] ?? '';
$storeHeader = $_SERVER['HTTP_X_SYNC_STORE'] ?? '';
$outletHeader = strtolower(trim((string)($_SERVER['HTTP_X_SYNC_OUTLET'] ?? '')));
$eventHeader = $_SERVER['HTTP_X_SYNC_EVENT'] ?? '';

if (!ctype_digit((string)$tsHeader) || abs(time() - (int)$tsHeader) > 300) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'Expired or invalid timestamp']);
    exit;
}

if (!hash_equals(SYNC_STORE_CODE, strtolower(trim((string)$storeHeader)))) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Store mismatch']);
    exit;
}

$expectedSig = 'sha256=' . hash_hmac('sha256', $tsHeader . '.' . $rawBody, SYNC_SECRET);
if (!hash_equals($expectedSig, (string)$sigHeader)) {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'Invalid webhook signature']);
    exit;
}

$payload = json_decode($rawBody, true);
if (!is_array($payload)) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Invalid JSON body']);
    exit;
}

if ($eventHeader === 'ping' || ($payload['event'] ?? '') === 'ping') {
    echo json_encode(['ok' => true, 'event' => 'ping', 'storeCode' => SYNC_STORE_CODE]);
    exit;
}

$outletCode = $outletHeader !== '' ? $outletHeader : strtolower(trim((string)($payload['outletCode'] ?? '')));
if (!preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/', $outletCode)) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Invalid X-Sync-Outlet code']);
    exit;
}

$weekKey = (string)($payload['weekKey'] ?? '');
$manifest = $payload['manifest'] ?? null;
$inventoryCsv = $payload['inventoryCsv'] ?? null;
$billingCsv = $payload['billingCsv'] ?? null;

if (
    !preg_match('/^\\d{4}-W\\d{2}$/', $weekKey) ||
    !is_array($manifest) ||
    !is_string($inventoryCsv) ||
    !is_string($billingCsv)
) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Invalid sync payload fields']);
    exit;
}

if (
    !hash_equals((string)($manifest['inventorySha256'] ?? ''), hash('sha256', $inventoryCsv)) ||
    !hash_equals((string)($manifest['billingSha256'] ?? ''), hash('sha256', $billingCsv))
) {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => 'Checksum mismatch']);
    exit;
}

$baseDir = rtrim(REPORTS_STORAGE_DIR, '/\\\\');
$weekDir = $baseDir . DIRECTORY_SEPARATOR . $outletCode . DIRECTORY_SEPARATOR . $weekKey;
if (!is_dir($weekDir) && !mkdir($weekDir, 0755, true) && !is_dir($weekDir)) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Unable to create report directory']);
    exit;
}

function writeFileAtomically(string $targetPath, string $contents): bool {
    $tmpPath = $targetPath . '.tmp.' . bin2hex(random_bytes(6));
    if (file_put_contents($tmpPath, $contents, LOCK_EX) === false) {
        @unlink($tmpPath);
        return false;
    }
    if (!rename($tmpPath, $targetPath)) {
        @unlink($tmpPath);
        return false;
    }
    return true;
}

if (
    !writeFileAtomically($weekDir . DIRECTORY_SEPARATOR . 'inventory.csv', $inventoryCsv) ||
    !writeFileAtomically($weekDir . DIRECTORY_SEPARATOR . 'billing.csv', $billingCsv)
) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Failed storing CSV files']);
    exit;
}

$manifestPath = $baseDir . DIRECTORY_SEPARATOR . 'manifest.json';
$currentManifest = ['storeName' => '${storeNamePhp}', 'storeCode' => SYNC_STORE_CODE, 'outlets' => []];
if (is_file($manifestPath)) {
    $decoded = json_decode((string)file_get_contents($manifestPath), true);
    if (is_array($decoded) && isset($decoded['outlets']) && is_array($decoded['outlets'])) {
        $currentManifest = $decoded;
    }
}

$currentManifest['storeName'] = (string)($manifest['storeName'] ?? '${storeNamePhp}');
$currentManifest['storeCode'] = SYNC_STORE_CODE;

$foundIndex = -1;
foreach ($currentManifest['outlets'] as $idx => $entry) {
    if (is_array($entry) && ($entry['outletCode'] ?? '') === $outletCode) {
        $foundIndex = $idx;
        break;
    }
}

$existingWeeks = $foundIndex >= 0 && is_array($currentManifest['outlets'][$foundIndex]['weeks'] ?? null)
    ? $currentManifest['outlets'][$foundIndex]['weeks']
    : [];
$filteredWeeks = array_values(array_filter(
    $existingWeeks,
    static fn ($w) => is_array($w) && ($w['weekKey'] ?? '') !== $weekKey
));
array_unshift($filteredWeeks, $manifest);
$outletRecord = [
    'outletCode' => $outletCode,
    'branchName' => (string)($manifest['branchName'] ?? $outletCode),
    'isMainOutlet' => (bool)($manifest['isMainOutlet'] ?? false),
    'weeks' => array_slice($filteredWeeks, 0, 104),
];

if ($foundIndex >= 0) {
    $currentManifest['outlets'][$foundIndex] = $outletRecord;
} else {
    $currentManifest['outlets'][] = $outletRecord;
}

usort($currentManifest['outlets'], static function ($a, $b) {
    $aMain = !empty($a['isMainOutlet']) ? 1 : 0;
    $bMain = !empty($b['isMainOutlet']) ? 1 : 0;
    if ($aMain !== $bMain) return $bMain <=> $aMain;
    return strcmp((string)($a['branchName'] ?? ''), (string)($b['branchName'] ?? ''));
});

if (!writeFileAtomically($manifestPath, json_encode($currentManifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES))) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Failed updating manifest']);
    exit;
}

echo json_encode([
    'ok' => true,
    'outletCode' => $outletCode,
    'weekKey' => $weekKey,
    'inventoryRows' => (int)($manifest['inventoryRows'] ?? 0),
    'billingRows' => (int)($manifest['billingRows'] ?? 0),
]);
`;

    const htaccess = `# Place inside /reports/.htaccess
Options -Indexes -ExecCGI
RemoveHandler .php .phtml .php5 .php7 .php8 .cgi .pl .py .sh
<FilesMatch "\\.(php|phtml|php5|php7|php8|cgi|pl|py|sh)$">
  Require all denied
</FilesMatch>
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
</IfModule>
`;

    const weeklyHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${storeNameHtml} — Weekly Public Reports</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 16px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
    h1 { margin: 0; font-size: 20px; }
    .note { margin: 6px 0 0; font-size: 12px; color: #64748b; }
    select, input { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; background: #fff; }
    .btn { display: inline-block; padding: 8px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font-size: 12px; font-weight: 600; text-decoration: none; cursor: pointer; }
    .btn.active { background: #0f766e; border-color: #0f766e; color: #fff; }
    .table-wrap { overflow-x: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { padding: 9px 12px; border-bottom: 1px solid #f1f5f9; text-align: left; white-space: nowrap; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
    .hash { font-family: ui-monospace, monospace; font-size: 11px; color: #64748b; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card row">
      <div>
        <h1 id="storeTitle">${storeNameHtml}</h1>
        <p class="note">Weekly Stock & Anonymized Billing Report · Patient and prescribing doctor details are excluded.</p>
      </div>
      <div class="row">
        <select id="outletSelect" aria-label="Select Outlet"></select>
        <select id="weekSelect" aria-label="Select Reporting Week"></select>
        <a id="dlInv" class="btn" download>Download Inventory CSV</a>
        <a id="dlBill" class="btn" download>Download Billing CSV</a>
      </div>
    </div>

    <div class="card row">
      <div class="row">
        <button id="tabInv" class="btn active" type="button">Inventory</button>
        <button id="tabBill" class="btn" type="button">Billing</button>
        <span id="hashBadge" class="hash"></span>
      </div>
      <input id="searchBox" type="search" placeholder="Search medicine, batch..." />
    </div>

    <div class="table-wrap">
      <table>
        <thead id="tblHead"></thead>
        <tbody id="tblBody"></tbody>
      </table>
    </div>
  </div>

  <script>
    (function () {
      var outlets = [];
      var currentOutlet = null;
      var currentWeek = null;
      var activeTab = 'inventory';
      var parsed = { headers: [], rows: [] };

      var outletSelect = document.getElementById('outletSelect');
      var weekSelect = document.getElementById('weekSelect');
      var searchBox = document.getElementById('searchBox');
      var tabInv = document.getElementById('tabInv');
      var tabBill = document.getElementById('tabBill');
      var dlInv = document.getElementById('dlInv');
      var dlBill = document.getElementById('dlBill');
      var hashBadge = document.getElementById('hashBadge');
      var tblHead = document.getElementById('tblHead');
      var tblBody = document.getElementById('tblBody');

      function parseCsv(text) {
        var recs = [], row = [], cell = '', inQ = false;
        for (var i = 0; i < text.length; i++) {
          var c = text[i], n = text[i + 1];
          if (inQ) {
            if (c === '"' && n === '"') { cell += '"'; i++; }
            else if (c === '"') { inQ = false; }
            else { cell += c; }
          } else if (c === '"') { inQ = true; }
          else if (c === ',') { row.push(cell); cell = ''; }
          else if (c === '\\r' && n === '\\n') { row.push(cell); recs.push(row); row = []; cell = ''; i++; }
          else if (c === '\\n' || c === '\\r') { row.push(cell); recs.push(row); row = []; cell = ''; }
          else { cell += c; }
        }
        if (cell.length > 0 || row.length > 0) { row.push(cell); recs.push(row); }
        var valid = recs.filter(function (r) { return r.some(function (v) { return v.trim() !== ''; }); });
        return valid.length ? { headers: valid[0], rows: valid.slice(1) } : { headers: [], rows: [] };
      }

      function renderTable() {
        var q = (searchBox.value || '').trim().toLowerCase();
        tblHead.textContent = '';
        tblBody.textContent = '';

        var trHead = document.createElement('tr');
        parsed.headers.forEach(function (h) {
          var th = document.createElement('th');
          th.textContent = h;
          trHead.appendChild(th);
        });
        tblHead.appendChild(trHead);

        var rows = q ? parsed.rows.filter(function (r) {
          return r.some(function (cell) { return String(cell).toLowerCase().indexOf(q) !== -1; });
        }) : parsed.rows;

        if (!rows.length) {
          var trEmpty = document.createElement('tr');
          var tdEmpty = document.createElement('td');
          tdEmpty.colSpan = Math.max(1, parsed.headers.length);
          tdEmpty.textContent = 'No records available.';
          trEmpty.appendChild(tdEmpty);
          tblBody.appendChild(trEmpty);
          return;
        }

        rows.forEach(function (r) {
          var tr = document.createElement('tr');
          parsed.headers.forEach(function (_, idx) {
            var td = document.createElement('td');
            td.textContent = r[idx] || '';
            tr.appendChild(td);
          });
          tblBody.appendChild(tr);
        });
      }

      function populateWeeks() {
        weekSelect.textContent = '';
        var weeks = (currentOutlet && currentOutlet.weeks) || [];
        weeks.forEach(function (w) {
          var opt = document.createElement('option');
          opt.value = w.weekKey;
          opt.textContent = w.weekKey + ' (' + w.fromDate + ' to ' + w.toDate + ')';
          weekSelect.appendChild(opt);
        });
        currentWeek = weeks[0] || null;
      }

      function loadCsv() {
        if (!currentOutlet || !currentWeek) return;
        var base = './reports/' + encodeURIComponent(currentOutlet.outletCode) + '/' + encodeURIComponent(currentWeek.weekKey) + '/';
        var invPath = base + encodeURIComponent(currentWeek.inventoryFile);
        var billPath = base + encodeURIComponent(currentWeek.billingFile);
        dlInv.href = invPath;
        dlBill.href = billPath;
        var sha = activeTab === 'inventory' ? currentWeek.inventorySha256 : currentWeek.billingSha256;
        hashBadge.textContent = sha ? ('SHA-256: ' + sha.slice(0, 12) + '...') : '';
        var url = activeTab === 'inventory' ? invPath : billPath;
        fetch(url, { cache: 'no-store' })
          .then(function (r) { return r.text(); })
          .then(function (txt) { parsed = parseCsv(txt); renderTable(); })
          .catch(function () { parsed = { headers: [], rows: [] }; renderTable(); });
      }

      tabInv.addEventListener('click', function () {
        activeTab = 'inventory';
        tabInv.className = 'btn active';
        tabBill.className = 'btn';
        loadCsv();
      });
      tabBill.addEventListener('click', function () {
        activeTab = 'billing';
        tabBill.className = 'btn active';
        tabInv.className = 'btn';
        loadCsv();
      });
      searchBox.addEventListener('input', renderTable);
      outletSelect.addEventListener('change', function () {
        var code = outletSelect.value;
        currentOutlet = outlets.find(function (o) { return o.outletCode === code; }) || null;
        populateWeeks();
        loadCsv();
      });
      weekSelect.addEventListener('change', function () {
        var wk = weekSelect.value;
        currentWeek = ((currentOutlet && currentOutlet.weeks) || []).find(function (w) { return w.weekKey === wk; }) || null;
        loadCsv();
      });

      fetch('./reports/manifest.json', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (data && data.storeName) document.getElementById('storeTitle').textContent = data.storeName;
          outlets = (data && Array.isArray(data.outlets)) ? data.outlets : [];
          outlets.forEach(function (o) {
            var opt = document.createElement('option');
            opt.value = o.outletCode;
            opt.textContent = o.branchName + ' (' + o.outletCode + ')';
            outletSelect.appendChild(opt);
          });
          currentOutlet = outlets[0] || null;
          populateWeeks();
          loadCsv();
        })
        .catch(function () {
          tblBody.textContent = '';
          var tr = document.createElement('tr');
          var td = document.createElement('td');
          td.textContent = 'No published weekly reports yet.';
          tr.appendChild(td);
          tblBody.appendChild(tr);
        });
    })();
  </script>
</body>
</html>
`;

    return {
      platformType: "html_php",
      label: "HTML / CSS + PHP (Shared Hosting)",
      summary:
        "Zero-dependency PHP webhook receiver + outlet-wise /reports/<outletCode>/<weekKey>/ storage + multi-outlet HTML viewer for cPanel, Hostinger, or GoDaddy.",
      endpointHint: "https://your-domain.in/sync-reports.php",
      steps: [
        "Upload reports-config.php outside public_html (recommended) and replace REPLACE_WITH_ROTATED_SECRET with the generated secret.",
        "Upload sync-reports.php and weekly-reports.html into your public web root.",
        "Create /reports/ inside public web root and upload reports/.htaccess so script execution inside /reports/ is blocked.",
        "Set Receiver Endpoint URL above to https://your-domain.in/sync-reports.php and run Test Connection.",
      ],
      files: [
        {
          filename: "reports-config.php",
          language: "php",
          description: "Store secret & store code outside public_html when possible.",
          content: configPhp,
        },
        {
          filename: "sync-reports.php",
          language: "php",
          description: "Multi-outlet signed webhook receiver validating X-Sync-Outlet & writing CSVs atomically.",
          content: syncPhp,
        },
        {
          filename: "reports/.htaccess",
          language: "apache",
          description: "Blocks script execution in the public reports directory.",
          content: htaccess,
        },
        {
          filename: "weekly-reports.html",
          language: "html",
          description: "Multi-outlet public white-label HTML table viewer with outlet + week dropdowns.",
          content: weeklyHtml,
        },
      ],
    };
  }

  if (params.platformType === "wordpress") {
    const wpPlugin = `<?php
/**
 * Plugin Name: Weekly Reports Sync
 * Description: Receives multi-outlet signed weekly stock and billing CSV reports and provides the [weekly_reports] shortcode.
 * Version: 2.0.0
 */

if (!defined('ABSPATH')) {
    exit;
}

define('WRS_STORE_CODE', '${storeCodePhp}');
define('WRS_STORE_NAME', '${storeNamePhp}');
// Define WRS_SYNC_SECRET inside wp-config.php, or set your rotated secret below:
if (!defined('WRS_SYNC_SECRET')) {
    define('WRS_SYNC_SECRET', 'REPLACE_WITH_ROTATED_SECRET');
}

add_action('rest_api_init', function () {
    register_rest_route('weekly-sync/v1', '/publish', [
        'methods' => 'POST',
        'callback' => 'wrs_handle_publish_request',
        'permission_callback' => '__return_true',
    ]);
});

function wrs_get_storage_dir(): string {
    $uploadDir = wp_upload_dir();
    return rtrim($uploadDir['basedir'], '/\\\\') . '/weekly-reports';
}

function wrs_get_storage_url(): string {
    $uploadDir = wp_upload_dir();
    return rtrim($uploadDir['baseurl'], '/') . '/weekly-reports';
}

function wrs_write_atomic(string $targetPath, string $contents): bool {
    $tmpPath = $targetPath . '.tmp.' . bin2hex(random_bytes(6));
    if (file_put_contents($tmpPath, $contents, LOCK_EX) === false) {
        @unlink($tmpPath);
        return false;
    }
    if (!rename($tmpPath, $targetPath)) {
        @unlink($tmpPath);
        return false;
    }
    return true;
}

function wrs_handle_publish_request(WP_REST_Request $request) {
    $rawBody = $request->get_body();
    if (!is_string($rawBody) || strlen($rawBody) > 8 * 1024 * 1024) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Payload exceeds 8 MB limit'], 413);
    }

    $ts = (string)$request->get_header('x-sync-timestamp');
    $sig = (string)$request->get_header('x-sync-signature');
    $store = strtolower(trim((string)$request->get_header('x-sync-store')));
    $outletHeader = strtolower(trim((string)$request->get_header('x-sync-outlet')));
    $event = (string)$request->get_header('x-sync-event');

    if (!ctype_digit($ts) || abs(time() - (int)$ts) > 300) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Expired or invalid timestamp'], 401);
    }
    if (!hash_equals(WRS_STORE_CODE, $store)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Store mismatch'], 403);
    }

    $expectedSig = 'sha256=' . hash_hmac('sha256', $ts . '.' . $rawBody, WRS_SYNC_SECRET);
    if (!hash_equals($expectedSig, $sig)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Invalid signature'], 401);
    }

    $payload = json_decode($rawBody, true);
    if (!is_array($payload)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Invalid JSON'], 400);
    }

    if ($event === 'ping' || ($payload['event'] ?? '') === 'ping') {
        return new WP_REST_Response(['ok' => true, 'event' => 'ping', 'storeCode' => WRS_STORE_CODE], 200);
    }

    $outletCode = $outletHeader !== '' ? $outletHeader : strtolower(trim((string)($payload['outletCode'] ?? '')));
    if (!preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/', $outletCode)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Invalid X-Sync-Outlet code'], 400);
    }

    $weekKey = (string)($payload['weekKey'] ?? '');
    $manifest = $payload['manifest'] ?? null;
    $inventoryCsv = $payload['inventoryCsv'] ?? null;
    $billingCsv = $payload['billingCsv'] ?? null;

    if (!preg_match('/^\\d{4}-W\\d{2}$/', $weekKey) || !is_array($manifest) || !is_string($inventoryCsv) || !is_string($billingCsv)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Invalid report payload'], 400);
    }

    if (
        !hash_equals((string)($manifest['inventorySha256'] ?? ''), hash('sha256', $inventoryCsv)) ||
        !hash_equals((string)($manifest['billingSha256'] ?? ''), hash('sha256', $billingCsv))
    ) {
        return new WP_REST_Response(['ok' => false, 'error' => 'SHA-256 verification failed'], 422);
    }

    $baseDir = wrs_get_storage_dir();
    $weekDir = $baseDir . '/' . $outletCode . '/' . $weekKey;
    if (!wp_mkdir_p($weekDir)) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Could not create directory'], 500);
    }

    $htaccessPath = $baseDir . '/.htaccess';
    if (!is_file($htaccessPath)) {
        wrs_write_atomic($htaccessPath, "Options -Indexes -ExecCGI\\n<FilesMatch \\"\\\\.(php|phtml|cgi|pl|py|sh)$\\">\\n  Require all denied\\n</FilesMatch>\\n");
    }

    if (
        !wrs_write_atomic($weekDir . '/inventory.csv', $inventoryCsv) ||
        !wrs_write_atomic($weekDir . '/billing.csv', $billingCsv)
    ) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Failed writing CSV files'], 500);
    }

    $manifestPath = $baseDir . '/manifest.json';
    $currentManifest = ['storeName' => WRS_STORE_NAME, 'storeCode' => WRS_STORE_CODE, 'outlets' => []];
    if (is_file($manifestPath)) {
        $decoded = json_decode((string)file_get_contents($manifestPath), true);
        if (is_array($decoded) && isset($decoded['outlets']) && is_array($decoded['outlets'])) {
            $currentManifest = $decoded;
        }
    }

    $currentManifest['storeName'] = (string)($manifest['storeName'] ?? WRS_STORE_NAME);
    $currentManifest['storeCode'] = WRS_STORE_CODE;

    $foundIdx = -1;
    foreach ($currentManifest['outlets'] as $idx => $entry) {
        if (is_array($entry) && ($entry['outletCode'] ?? '') === $outletCode) {
            $foundIdx = $idx;
            break;
        }
    }

    $existingWeeks = $foundIdx >= 0 && is_array($currentManifest['outlets'][$foundIdx]['weeks'] ?? null)
        ? $currentManifest['outlets'][$foundIdx]['weeks']
        : [];
    $filtered = array_values(array_filter(
        $existingWeeks,
        static fn ($w) => is_array($w) && ($w['weekKey'] ?? '') !== $weekKey
    ));
    array_unshift($filtered, $manifest);
    $outletEntry = [
        'outletCode' => $outletCode,
        'branchName' => (string)($manifest['branchName'] ?? $outletCode),
        'isMainOutlet' => (bool)($manifest['isMainOutlet'] ?? false),
        'weeks' => array_slice($filtered, 0, 104),
    ];
    if ($foundIdx >= 0) {
        $currentManifest['outlets'][$foundIdx] = $outletEntry;
    } else {
        $currentManifest['outlets'][] = $outletEntry;
    }

    usort($currentManifest['outlets'], static function ($a, $b) {
        $aMain = !empty($a['isMainOutlet']) ? 1 : 0;
        $bMain = !empty($b['isMainOutlet']) ? 1 : 0;
        if ($aMain !== $bMain) return $bMain <=> $aMain;
        return strcmp((string)($a['branchName'] ?? ''), (string)($b['branchName'] ?? ''));
    });

    if (!wrs_write_atomic($manifestPath, wp_json_encode($currentManifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES))) {
        return new WP_REST_Response(['ok' => false, 'error' => 'Failed updating manifest'], 500);
    }

    return new WP_REST_Response([
        'ok' => true,
        'outletCode' => $outletCode,
        'weekKey' => $weekKey,
        'inventoryRows' => (int)($manifest['inventoryRows'] ?? 0),
        'billingRows' => (int)($manifest['billingRows'] ?? 0),
    ], 200);
}

add_shortcode('weekly_reports', function () {
    $baseUrl = wrs_get_storage_url();
    $manifestUrl = esc_url($baseUrl . '/manifest.json');
    $baseJs = wp_json_encode($baseUrl);
    $manifestJs = wp_json_encode($manifestUrl);
    $titleHtml = esc_html(WRS_STORE_NAME);

    ob_start();
    ?>
    <div id="wrs-reports-app" style="max-width:1100px;margin:20px auto;font-family:system-ui,sans-serif;">
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:14px;display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;">
        <div>
          <h2 id="wrs-title" style="margin:0;font-size:20px;"><?php echo $titleHtml; ?></h2>
          <p style="margin:4px 0 0;font-size:12px;color:#64748b;">Weekly Stock & Anonymized Billing Report · Patient and prescribing doctor details are excluded.</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <select id="wrs-outlet" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;"></select>
          <select id="wrs-week" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;"></select>
          <a id="wrs-dl-inv" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;text-decoration:none;color:#0f172a;" download>Inventory CSV</a>
          <a id="wrs-dl-bill" style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;text-decoration:none;color:#0f172a;" download>Billing CSV</a>
        </div>
      </div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;">
        <div style="display:flex;gap:8px;align-items:center;">
          <button id="wrs-tab-inv" type="button" style="padding:7px 12px;border-radius:8px;border:1px solid #0f766e;background:#0f766e;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">Inventory</button>
          <button id="wrs-tab-bill" type="button" style="padding:7px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:12px;font-weight:600;cursor:pointer;">Billing</button>
          <span id="wrs-sha" style="font-family:monospace;font-size:11px;color:#64748b;"></span>
        </div>
        <input id="wrs-search" type="search" placeholder="Filter records..." style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;" />
      </div>
      <div style="overflow-x:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
          <thead id="wrs-head"></thead>
          <tbody id="wrs-body"></tbody>
        </table>
      </div>
    </div>
    <script>
    (function(){
      var baseUrl = <?php echo $baseJs; ?>;
      var manifestUrl = <?php echo $manifestJs; ?>;
      var outlets = [], currentOutlet = null, currentWeek = null, activeTab = 'inventory', parsed = {headers:[], rows:[]};
      var outletEl = document.getElementById('wrs-outlet'), weekEl = document.getElementById('wrs-week'), searchEl = document.getElementById('wrs-search');
      var headEl = document.getElementById('wrs-head'), bodyEl = document.getElementById('wrs-body');
      var shaEl = document.getElementById('wrs-sha'), dlInv = document.getElementById('wrs-dl-inv'), dlBill = document.getElementById('wrs-dl-bill');
      var tabInv = document.getElementById('wrs-tab-inv'), tabBill = document.getElementById('wrs-tab-bill');

      function parseCsv(text){
        var recs=[], row=[], cell='', inQ=false;
        for(var i=0;i<text.length;i++){
          var c=text[i], n=text[i+1];
          if(inQ){ if(c==='"'&&n==='"'){cell+='"';i++;} else if(c==='"'){inQ=false;} else{cell+=c;} }
          else if(c==='"'){inQ=true;} else if(c===','){row.push(cell);cell='';}
          else if(c==='\\r'&&n==='\\n'){row.push(cell);recs.push(row);row=[];cell='';i++;}
          else if(c==='\\n'||c==='\\r'){row.push(cell);recs.push(row);row=[];cell='';}
          else{cell+=c;}
        }
        if(cell.length||row.length){row.push(cell);recs.push(row);}
        var valid=recs.filter(function(r){return r.some(function(v){return v.trim()!=='';});});
        return valid.length?{headers:valid[0],rows:valid.slice(1)}:{headers:[],rows:[]};
      }
      function render(){
        var q=(searchEl.value||'').trim().toLowerCase();
        headEl.textContent=''; bodyEl.textContent='';
        var trh=document.createElement('tr');
        parsed.headers.forEach(function(h){var th=document.createElement('th');th.style.cssText='padding:9px 12px;background:#f8fafc;border-bottom:1px solid #e2e8f0;text-align:left;';th.textContent=h;trh.appendChild(th);});
        headEl.appendChild(trh);
        var rows=q?parsed.rows.filter(function(r){return r.some(function(v){return String(v).toLowerCase().indexOf(q)!==-1;});}):parsed.rows;
        rows.forEach(function(r){
          var tr=document.createElement('tr');
          parsed.headers.forEach(function(_,idx){var td=document.createElement('td');td.style.cssText='padding:8px 12px;border-bottom:1px solid #f1f5f9;';td.textContent=r[idx]||'';tr.appendChild(td);});
          bodyEl.appendChild(tr);
        });
      }
      function populateWeeks(){
        weekEl.textContent='';
        var wks=(currentOutlet&&currentOutlet.weeks)||[];
        wks.forEach(function(w){var o=document.createElement('option');o.value=w.weekKey;o.textContent=w.weekKey+' ('+w.fromDate+' to '+w.toDate+')';weekEl.appendChild(o);});
        currentWeek=wks[0]||null;
      }
      function loadCsv(){
        if(!currentOutlet||!currentWeek)return;
        var root=baseUrl+'/'+encodeURIComponent(currentOutlet.outletCode)+'/'+encodeURIComponent(currentWeek.weekKey);
        var inv=root+'/'+encodeURIComponent(currentWeek.inventoryFile);
        var bill=root+'/'+encodeURIComponent(currentWeek.billingFile);
        dlInv.href=inv; dlBill.href=bill;
        var sha=activeTab==='inventory'?currentWeek.inventorySha256:currentWeek.billingSha256;
        shaEl.textContent=sha?'SHA-256: '+sha.slice(0,12)+'...':'';
        fetch(activeTab==='inventory'?inv:bill,{cache:'no-store'}).then(function(r){return r.text();}).then(function(t){parsed=parseCsv(t);render();});
      }
      tabInv.addEventListener('click',function(){activeTab='inventory';tabInv.style.background='#0f766e';tabInv.style.color='#fff';tabBill.style.background='#fff';tabBill.style.color='#0f172a';loadCsv();});
      tabBill.addEventListener('click',function(){activeTab='billing';tabBill.style.background='#0f766e';tabBill.style.color='#fff';tabInv.style.background='#fff';tabInv.style.color='#0f172a';loadCsv();});
      searchEl.addEventListener('input',render);
      outletEl.addEventListener('change',function(){currentOutlet=outlets.find(function(o){return o.outletCode===outletEl.value;})||null;populateWeeks();loadCsv();});
      weekEl.addEventListener('change',function(){currentWeek=((currentOutlet&&currentOutlet.weeks)||[]).find(function(w){return w.weekKey===weekEl.value;})||null;loadCsv();});
      fetch(manifestUrl,{cache:'no-store'}).then(function(r){return r.json();}).then(function(data){
        if(data&&data.storeName)document.getElementById('wrs-title').textContent=data.storeName;
        outlets=(data&&Array.isArray(data.outlets))?data.outlets:[];
        outlets.forEach(function(o){var op=document.createElement('option');op.value=o.outletCode;op.textContent=o.branchName+' ('+o.outletCode+')';outletEl.appendChild(op);});
        currentOutlet=outlets[0]||null; populateWeeks(); loadCsv();
      });
    })();
    </script>
    <?php
    return ob_get_clean();
});
`;

    return {
      platformType: "wordpress",
      label: "WordPress Plugin + [weekly_reports] Shortcode",
      summary:
        "Multi-outlet WordPress plugin registering /wp-json/weekly-sync/v1/publish with outlet-wise uploads storage and [weekly_reports] shortcode.",
      endpointHint: "https://your-wordpress-site.in/wp-json/weekly-sync/v1/publish",
      steps: [
        "Upload weekly-reports-sync.php to wp-content/plugins/weekly-reports-sync/weekly-reports-sync.php (or wp-content/mu-plugins/).",
        "Set WRS_SYNC_SECRET inside wp-config.php (recommended) or replace REPLACE_WITH_ROTATED_SECRET in the plugin file.",
        "Activate the plugin in WordPress Admin and place [weekly_reports] on any page or Elementor shortcode block.",
        "Set Receiver Endpoint URL above to https://your-site.in/wp-json/weekly-sync/v1/publish and run Test Connection.",
      ],
      files: [
        {
          filename: "weekly-reports-sync.php",
          language: "php",
          description: "Complete WordPress REST endpoint + multi-outlet uploads storage + [weekly_reports] shortcode.",
          content: wpPlugin,
        },
      ],
    };
  }

  if (params.platformType === "nextjs_node") {
    const syncRoute = `import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

const SYNC_SECRET = process.env.REPORTS_SYNC_SECRET || "REPLACE_WITH_ROTATED_SECRET";
const STORE_CODE = "${storeCode}";
const REPORTS_DIR = process.env.REPORTS_DIR || path.join(process.cwd(), "data", "weekly-reports");
const MAX_BYTES = 8 * 1024 * 1024;
const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WEEK_KEY_RE = /^\\d{4}-W\\d{2}$/;

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function writeAtomic(filePath: string, data: string): Promise<void> {
  const tmpPath = \`\${filePath}.tmp.\${crypto.randomBytes(6).toString("hex")}\`;
  await fs.writeFile(tmpPath, data, "utf8");
  await fs.rename(tmpPath, filePath);
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: "Payload too large" }, { status: 413 });
  }

  const ts = req.headers.get("x-sync-timestamp") ?? "";
  const sig = req.headers.get("x-sync-signature") ?? "";
  const store = (req.headers.get("x-sync-store") ?? "").trim().toLowerCase();
  const outletHeader = (req.headers.get("x-sync-outlet") ?? "").trim().toLowerCase();
  const event = req.headers.get("x-sync-event") ?? "";

  if (!/^\\d+$/.test(ts) || Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300) {
    return NextResponse.json({ ok: false, error: "Invalid timestamp" }, { status: 401 });
  }
  if (!timingSafeMatch(STORE_CODE, store)) {
    return NextResponse.json({ ok: false, error: "Store mismatch" }, { status: 403 });
  }

  const expectedSig =
    "sha256=" + crypto.createHmac("sha256", SYNC_SECRET).update(\`\${ts}.\${rawBody}\`).digest("hex");
  if (!timingSafeMatch(expectedSig, sig)) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  if (event === "ping" || payload?.event === "ping") {
    return NextResponse.json({ ok: true, event: "ping", storeCode: STORE_CODE });
  }

  const outletCode = outletHeader || String(payload?.outletCode ?? "").trim().toLowerCase();
  if (!OUTLET_CODE_RE.test(outletCode)) {
    return NextResponse.json({ ok: false, error: "Invalid X-Sync-Outlet code" }, { status: 400 });
  }

  const { weekKey, manifest, inventoryCsv, billingCsv } = payload ?? {};
  if (
    typeof weekKey !== "string" ||
    !WEEK_KEY_RE.test(weekKey) ||
    !manifest ||
    typeof inventoryCsv !== "string" ||
    typeof billingCsv !== "string"
  ) {
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }

  const invHash = crypto.createHash("sha256").update(inventoryCsv, "utf8").digest("hex");
  const billHash = crypto.createHash("sha256").update(billingCsv, "utf8").digest("hex");
  if (!timingSafeMatch(String(manifest.inventorySha256 || ""), invHash) || !timingSafeMatch(String(manifest.billingSha256 || ""), billHash)) {
    return NextResponse.json({ ok: false, error: "Checksum mismatch" }, { status: 422 });
  }

  const weekDir = path.join(REPORTS_DIR, outletCode, weekKey);
  await fs.mkdir(weekDir, { recursive: true });
  await writeAtomic(path.join(weekDir, "inventory.csv"), inventoryCsv);
  await writeAtomic(path.join(weekDir, "billing.csv"), billingCsv);

  const manifestPath = path.join(REPORTS_DIR, "manifest.json");
  let index: {
    storeName: string;
    storeCode: string;
    outlets: Array<{ outletCode: string; branchName: string; isMainOutlet: boolean; weeks: Array<Record<string, unknown>> }>;
  } = { storeName: String(manifest.storeName || "${storeNamePhp}"), storeCode: STORE_CODE, outlets: [] };

  try {
    const existing = JSON.parse(await fs.readFile(manifestPath, "utf8"));
    if (existing && Array.isArray(existing.outlets)) index = existing;
  } catch {
    // First publish
  }

  index.storeName = String(manifest.storeName || index.storeName);
  index.storeCode = STORE_CODE;

  const existingOutlet = index.outlets.find((o) => o.outletCode === outletCode);
  const nextWeeks = [
    manifest,
    ...(existingOutlet?.weeks ?? []).filter((w) => w.weekKey !== weekKey),
  ].slice(0, 104);

  const nextOutlet = {
    outletCode,
    branchName: String(manifest.branchName || outletCode),
    isMainOutlet: Boolean(manifest.isMainOutlet),
    weeks: nextWeeks,
  };

  index.outlets = [
    ...index.outlets.filter((o) => o.outletCode !== outletCode),
    nextOutlet,
  ].sort((a, b) => Number(b.isMainOutlet) - Number(a.isMainOutlet) || a.branchName.localeCompare(b.branchName));

  await writeAtomic(manifestPath, JSON.stringify(index, null, 2));

  return NextResponse.json({ ok: true, outletCode, weekKey });
}
`;

    const fileServeRoute = `import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const REPORTS_DIR = process.env.REPORTS_DIR || path.join(process.cwd(), "data", "weekly-reports");
const ALLOWED_FILES = new Set(["inventory.csv", "billing.csv"]);
const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WEEK_KEY_RE = /^\\d{4}-W\\d{2}$/;

export async function GET(
  _req: Request,
  context: { params: Promise<{ outletCode: string; weekKey: string; file: string }> }
) {
  const { outletCode, weekKey, file } = await context.params;
  if (!OUTLET_CODE_RE.test(outletCode) || !WEEK_KEY_RE.test(weekKey) || !ALLOWED_FILES.has(file)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const data = await fs.readFile(path.join(REPORTS_DIR, outletCode, weekKey, file), "utf8");
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": \`inline; filename="\${outletCode}-\${weekKey}-\${file}"\`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
`;

    const manifestRoute = `import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const REPORTS_DIR = process.env.REPORTS_DIR || path.join(process.cwd(), "data", "weekly-reports");

export async function GET() {
  try {
    const json = await fs.readFile(path.join(REPORTS_DIR, "manifest.json"), "utf8");
    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { storeName: "${storeNamePhp}", storeCode: "${storeCode}", outlets: [] },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
`;

    return {
      platformType: "nextjs_node",
      label: "Next.js App Router (Node.js / VPS Disk)",
      summary:
        "Self-hosted Next.js route handlers storing per-outlet CSVs atomically under REPORTS_DIR/<outletCode>/<weekKey>/ plus merged root manifest.json.",
      endpointHint: "https://your-domain.in/api/sync-reports",
      steps: [
        "Set REPORTS_SYNC_SECRET in your Next.js server environment using the generated secret.",
        "Add app/api/sync-reports/route.ts, app/reports/manifest.json/route.ts, and app/reports/[outletCode]/[weekKey]/[file]/route.ts.",
        "Render <WeeklyReportsViewer /> inside your public /weekly-reports page.",
        "Verify your endpoint at https://your-domain.in/api/sync-reports via Test Connection.",
      ],
      files: [
        {
          filename: "app/api/sync-reports/route.ts",
          language: "ts",
          description: "Multi-outlet webhook receiver validating X-Sync-Outlet and writing atomically to REPORTS_DIR.",
          content: syncRoute,
        },
        {
          filename: "app/reports/[outletCode]/[weekKey]/[file]/route.ts",
          language: "ts",
          description: "Allowlisted outlet CSV route handler with nosniff header.",
          content: fileServeRoute,
        },
        {
          filename: "app/reports/manifest.json/route.ts",
          language: "ts",
          description: "Multi-outlet manifest endpoint consumed by the public viewer.",
          content: manifestRoute,
        },
        {
          filename: "components/WeeklyReportsViewer.tsx",
          language: "tsx",
          description: "Multi-outlet neutral React viewer component.",
          content: buildNeutralMultiOutletReactViewer("/reports/manifest.json", "/reports"),
        },
      ],
    };
  }

  if (params.platformType === "nextjs_serverless") {
    const adapterTs = `// Storage adapter for ephemeral serverless runtimes (Vercel, Netlify, AWS Lambda).
// Local filesystem writes are NOT persisted across serverless invocations; wire this adapter to
// Cloudflare R2, AWS S3, or Vercel Blob.

export interface ReportsStorageAdapter {
  getText(key: string): Promise<string | null>;
  putText(key: string, body: string, contentType: string): Promise<void>;
}

export const reportsStorage: ReportsStorageAdapter = {
  async getText(key: string): Promise<string | null> {
    // Example (Vercel Blob / R2 / S3): fetch object by key (e.g. "weekly-reports/" + key)
    throw new Error(\`Configure reportsStorage.getText for key: \${key}\`);
  },
  async putText(key: string, _body: string, _contentType: string): Promise<void> {
    // Example (R2 / S3 PutObject or Vercel Blob put): persist object cleanly
    throw new Error(\`Configure reportsStorage.putText for key: \${key}\`);
  },
};
`;

    const serverlessSyncRoute = `import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { reportsStorage } from "@/lib/reports-storage";

const SYNC_SECRET = process.env.REPORTS_SYNC_SECRET || "REPLACE_WITH_ROTATED_SECRET";
const STORE_CODE = "${storeCode}";
const MAX_BYTES = 8 * 1024 * 1024;
const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WEEK_KEY_RE = /^\\d{4}-W\\d{2}$/;

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: "Payload too large" }, { status: 413 });
  }

  const ts = req.headers.get("x-sync-timestamp") ?? "";
  const sig = req.headers.get("x-sync-signature") ?? "";
  const store = (req.headers.get("x-sync-store") ?? "").trim().toLowerCase();
  const outletHeader = (req.headers.get("x-sync-outlet") ?? "").trim().toLowerCase();
  const event = req.headers.get("x-sync-event") ?? "";

  if (!/^\\d+$/.test(ts) || Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300) {
    return NextResponse.json({ ok: false, error: "Invalid timestamp" }, { status: 401 });
  }
  if (!timingSafeMatch(STORE_CODE, store)) {
    return NextResponse.json({ ok: false, error: "Store mismatch" }, { status: 403 });
  }

  const expectedSig =
    "sha256=" + crypto.createHmac("sha256", SYNC_SECRET).update(\`\${ts}.\${rawBody}\`).digest("hex");
  if (!timingSafeMatch(expectedSig, sig)) {
    return NextResponse.json({ ok: false, error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  if (event === "ping" || payload?.event === "ping") {
    return NextResponse.json({ ok: true, event: "ping", storeCode: STORE_CODE });
  }

  const outletCode = outletHeader || String(payload?.outletCode ?? "").trim().toLowerCase();
  if (!OUTLET_CODE_RE.test(outletCode)) {
    return NextResponse.json({ ok: false, error: "Invalid X-Sync-Outlet code" }, { status: 400 });
  }

  const { weekKey, manifest, inventoryCsv, billingCsv } = payload ?? {};
  if (
    typeof weekKey !== "string" ||
    !WEEK_KEY_RE.test(weekKey) ||
    !manifest ||
    typeof inventoryCsv !== "string" ||
    typeof billingCsv !== "string"
  ) {
    return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
  }

  const invHash = crypto.createHash("sha256").update(inventoryCsv, "utf8").digest("hex");
  const billHash = crypto.createHash("sha256").update(billingCsv, "utf8").digest("hex");
  if (!timingSafeMatch(String(manifest.inventorySha256 || ""), invHash) || !timingSafeMatch(String(manifest.billingSha256 || ""), billHash)) {
    return NextResponse.json({ ok: false, error: "Checksum mismatch" }, { status: 422 });
  }

  await reportsStorage.putText(\`\${outletCode}/\${weekKey}/inventory.csv\`, inventoryCsv, "text/csv; charset=utf-8");
  await reportsStorage.putText(\`\${outletCode}/\${weekKey}/billing.csv\`, billingCsv, "text/csv; charset=utf-8");

  let index: {
    storeName: string;
    storeCode: string;
    outlets: Array<{ outletCode: string; branchName: string; isMainOutlet: boolean; weeks: Array<Record<string, unknown>> }>;
  } = { storeName: String(manifest.storeName || "${storeNamePhp}"), storeCode: STORE_CODE, outlets: [] };

  const existing = await reportsStorage.getText("manifest.json");
  if (existing) {
    const parsed = JSON.parse(existing);
    if (parsed && Array.isArray(parsed.outlets)) index = parsed;
  }

  index.storeName = String(manifest.storeName || index.storeName);
  index.storeCode = STORE_CODE;

  const prevOutlet = index.outlets.find((o) => o.outletCode === outletCode);
  const nextWeeks = [manifest, ...(prevOutlet?.weeks ?? []).filter((w) => w.weekKey !== weekKey)].slice(0, 104);
  const nextOutlet = {
    outletCode,
    branchName: String(manifest.branchName || outletCode),
    isMainOutlet: Boolean(manifest.isMainOutlet),
    weeks: nextWeeks,
  };

  index.outlets = [
    ...index.outlets.filter((o) => o.outletCode !== outletCode),
    nextOutlet,
  ].sort((a, b) => Number(b.isMainOutlet) - Number(a.isMainOutlet) || a.branchName.localeCompare(b.branchName));

  await reportsStorage.putText("manifest.json", JSON.stringify(index, null, 2), "application/json; charset=utf-8");

  return NextResponse.json({ ok: true, outletCode, weekKey });
}
`;

    const serverlessServeRoute = `import { NextResponse } from "next/server";
import { reportsStorage } from "@/lib/reports-storage";

const ALLOWED_FILES = new Set(["inventory.csv", "billing.csv"]);
const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WEEK_KEY_RE = /^\\d{4}-W\\d{2}$/;

export async function GET(
  _req: Request,
  context: { params: Promise<{ outletCode: string; weekKey: string; file: string }> }
) {
  const { outletCode, weekKey, file } = await context.params;
  if (!OUTLET_CODE_RE.test(outletCode) || !WEEK_KEY_RE.test(weekKey) || !ALLOWED_FILES.has(file)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const content = await reportsStorage.getText(\`\${outletCode}/\${weekKey}/\${file}\`);
  if (!content) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return new NextResponse(content, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": \`inline; filename="\${outletCode}-\${weekKey}-\${file}"\`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
`;

    const serverlessManifestRoute = `import { NextResponse } from "next/server";
import { reportsStorage } from "@/lib/reports-storage";

export async function GET() {
  const json = await reportsStorage.getText("manifest.json");
  if (!json) {
    return NextResponse.json(
      { storeName: "${storeNamePhp}", storeCode: "${storeCode}", outlets: [] },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
  return new NextResponse(json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
`;

    return {
      platformType: "nextjs_serverless",
      label: "Next.js Serverless (Vercel / Netlify + Object Storage)",
      summary:
        "Serverless-safe multi-outlet receiver using an object storage adapter (Cloudflare R2, AWS S3, or Vercel Blob) because serverless local disks are ephemeral.",
      endpointHint: "https://your-domain.in/api/sync-reports",
      steps: [
        "Important: Local disk on Vercel/Netlify resets across invocations; implement lib/reports-storage.ts using R2, S3, or Vercel Blob.",
        "Configure REPORTS_SYNC_SECRET and storage credentials in your hosting environment.",
        "Deploy app/api/sync-reports/route.ts, app/reports/manifest.json/route.ts, and app/reports/[outletCode]/[weekKey]/[file]/route.ts.",
        "Embed <WeeklyReportsViewer /> on your public reports page.",
      ],
      files: [
        {
          filename: "lib/reports-storage.ts",
          language: "ts",
          description: "Object storage adapter required for serverless multi-outlet persistence.",
          content: adapterTs,
        },
        {
          filename: "app/api/sync-reports/route.ts",
          language: "ts",
          description: "HMAC-verified multi-outlet webhook handler storing CSVs in object storage.",
          content: serverlessSyncRoute,
        },
        {
          filename: "app/reports/[outletCode]/[weekKey]/[file]/route.ts",
          language: "ts",
          description: "Same-domain multi-outlet CSV route handler.",
          content: serverlessServeRoute,
        },
        {
          filename: "app/reports/manifest.json/route.ts",
          language: "ts",
          description: "Same-domain multi-outlet manifest route handler.",
          content: serverlessManifestRoute,
        },
        {
          filename: "components/WeeklyReportsViewer.tsx",
          language: "tsx",
          description: "Multi-outlet neutral React viewer component.",
          content: buildNeutralMultiOutletReactViewer("/reports/manifest.json", "/reports"),
        },
      ],
    };
  }

  if (params.platformType === "react_static_edge") {
    const workerJs = `// Cloudflare Worker + R2 bucket (binding: REPORTS_BUCKET, secret: SYNC_SECRET)
const STORE_CODE = "${storeCode}";
const MAX_BYTES = 8 * 1024 * 1024;
const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const WEEK_KEY_RE = /^\\d{4}-W\\d{2}$/;

function toHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(aStr, bStr) {
  const enc = new TextEncoder();
  const a = enc.encode(String(aStr));
  const b = enc.encode(String(bStr));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(sig);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return toHex(digest);
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "X-Content-Type-Options": "nosniff",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method === "POST" && url.pathname === "/api/sync-reports") {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).length > MAX_BYTES) {
        return Response.json({ ok: false, error: "Payload too large" }, { status: 413 });
      }

      const ts = request.headers.get("x-sync-timestamp") || "";
      const sig = request.headers.get("x-sync-signature") || "";
      const store = (request.headers.get("x-sync-store") || "").trim().toLowerCase();
      const outletHeader = (request.headers.get("x-sync-outlet") || "").trim().toLowerCase();
      const event = request.headers.get("x-sync-event") || "";

      if (!/^\\d+$/.test(ts) || Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300) {
        return Response.json({ ok: false, error: "Invalid timestamp" }, { status: 401 });
      }
      if (!constantTimeEqual(STORE_CODE, store)) {
        return Response.json({ ok: false, error: "Store mismatch" }, { status: 403 });
      }

      const expected = "sha256=" + (await hmacSha256Hex(env.SYNC_SECRET || "REPLACE_WITH_ROTATED_SECRET", \`\${ts}.\${rawBody}\`));
      if (!constantTimeEqual(expected, sig)) {
        return Response.json({ ok: false, error: "Invalid signature" }, { status: 401 });
      }

      const payload = JSON.parse(rawBody);
      if (event === "ping" || payload?.event === "ping") {
        return Response.json({ ok: true, event: "ping", storeCode: STORE_CODE });
      }

      const outletCode = outletHeader || String(payload?.outletCode || "").trim().toLowerCase();
      if (!OUTLET_CODE_RE.test(outletCode)) {
        return Response.json({ ok: false, error: "Invalid X-Sync-Outlet code" }, { status: 400 });
      }

      const { weekKey, manifest, inventoryCsv, billingCsv } = payload || {};
      if (typeof weekKey !== "string" || !WEEK_KEY_RE.test(weekKey) || !manifest || typeof inventoryCsv !== "string" || typeof billingCsv !== "string") {
        return Response.json({ ok: false, error: "Invalid payload" }, { status: 400 });
      }

      if (!constantTimeEqual(manifest.inventorySha256 || "", await sha256Hex(inventoryCsv)) ||
          !constantTimeEqual(manifest.billingSha256 || "", await sha256Hex(billingCsv))) {
        return Response.json({ ok: false, error: "Checksum mismatch" }, { status: 422 });
      }

      await env.REPORTS_BUCKET.put(\`\${outletCode}/\${weekKey}/inventory.csv\`, inventoryCsv, {
        httpMetadata: { contentType: "text/csv; charset=utf-8" },
      });
      await env.REPORTS_BUCKET.put(\`\${outletCode}/\${weekKey}/billing.csv\`, billingCsv, {
        httpMetadata: { contentType: "text/csv; charset=utf-8" },
      });

      let index = { storeName: String(manifest.storeName || "${storeNamePhp}"), storeCode: STORE_CODE, outlets: [] };
      const existingObj = await env.REPORTS_BUCKET.get("manifest.json");
      if (existingObj) {
        const parsed = await existingObj.json();
        if (parsed && Array.isArray(parsed.outlets)) index = parsed;
      }

      index.storeName = String(manifest.storeName || index.storeName);
      index.storeCode = STORE_CODE;

      const prevOutlet = index.outlets.find((o) => o.outletCode === outletCode);
      const nextWeeks = [manifest, ...(prevOutlet?.weeks || []).filter((w) => w.weekKey !== weekKey)].slice(0, 104);
      const nextOutlet = {
        outletCode,
        branchName: String(manifest.branchName || outletCode),
        isMainOutlet: Boolean(manifest.isMainOutlet),
        weeks: nextWeeks,
      };
      index.outlets = [
        ...index.outlets.filter((o) => o.outletCode !== outletCode),
        nextOutlet,
      ].sort((a, b) => Number(b.isMainOutlet) - Number(a.isMainOutlet) || a.branchName.localeCompare(b.branchName));

      await env.REPORTS_BUCKET.put("manifest.json", JSON.stringify(index, null, 2), {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      });

      return Response.json({ ok: true, outletCode, weekKey });
    }

    if (request.method === "GET" && url.pathname === "/reports/manifest.json") {
      const obj = await env.REPORTS_BUCKET.get("manifest.json");
      const body = obj ? await obj.text() : JSON.stringify({ storeName: "${storeNamePhp}", storeCode: STORE_CODE, outlets: [] });
      return new Response(body, {
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    const match = url.pathname.match(/^\\/reports\\/([a-z0-9][a-z0-9-]{0,63})\\/(\\d{4}-W\\d{2})\\/(inventory\\.csv|billing\\.csv)$/);
    if (request.method === "GET" && match) {
      const obj = await env.REPORTS_BUCKET.get(\`\${match[1]}/\${match[2]}/\${match[3]}\`);
      if (!obj) return new Response("Not found", { status: 404, headers: CORS_HEADERS });
      return new Response(await obj.text(), {
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    return new Response("Not found", { status: 404, headers: CORS_HEADERS });
  },
};
`;

    return {
      platformType: "react_static_edge",
      label: "React SPA / Static Site + Cloudflare Worker & R2",
      summary:
        "Edge multi-outlet webhook receiver on Cloudflare Workers + R2 storage paired with a multi-outlet React viewer for Vite, CRA, or static sites.",
      endpointHint: "https://reports.your-domain.in/api/sync-reports",
      steps: [
        "Create a Cloudflare R2 bucket and bind it as REPORTS_BUCKET to the Worker.",
        "Add SYNC_SECRET as a Cloudflare Worker secret with the rotated secret.",
        "Map a custom route or subdomain (e.g. reports.your-domain.in/*) to worker.js.",
        "Use WeeklyReportsWidget.tsx inside your React SPA pointing to your Worker URL.",
      ],
      files: [
        {
          filename: "worker.js",
          language: "js",
          description: "Cloudflare Worker + R2 multi-outlet receiver and CSV/manifest server.",
          content: workerJs,
        },
        {
          filename: "WeeklyReportsWidget.tsx",
          language: "tsx",
          description: "Multi-outlet neutral React SPA viewer component.",
          content: buildNeutralMultiOutletReactViewer(
            "https://reports.your-domain.in/reports/manifest.json",
            "https://reports.your-domain.in/reports"
          ),
        },
      ],
    };
  }

  const webhookSpecMd = `# Multi-Outlet Weekly Compliance Sync — Universal Webhook Receiver Specification

Use this specification for any custom backend (Laravel, Express, Django, FastAPI, Rails, Go) or edge proxy when integrating with closed website builders (Wix / Shopify).

---

## 1. Outbound HTTP Request

- **Method:** \`POST <endpointUrl>\`
- **Delivery Pattern:** Outlets are pushed sequentially per run (1 request per active scoped outlet) so each payload remains compact and isolated.
- **Timeout:** 15 seconds (redirects are disabled; return direct \`2xx\` without \`3xx\`)
- **Max Payload:** 8 MB UTF-8 JSON per outlet

### Request Headers

| Header | Description |
| --- | --- |
| \`Content-Type\` | \`application/json\` |
| \`User-Agent\` | \`ReportSync/1.0\` |
| \`X-Sync-Timestamp\` | Unix epoch seconds as string (verify within \`±300s\`) |
| \`X-Sync-Signature\` | \`sha256=<lowercase-hex>\` HMAC-SHA256 over \`"\${timestamp}.\${rawBody}"\` |
| \`X-Sync-Store\` | Store code configured for the tenant (\`${storeCode}\`) |
| \`X-Sync-Outlet\` | URL-safe outlet slug (\`/^[a-z0-9][a-z0-9-]{0,63}$/\`). **Omitted on \`ping\` events.** |
| \`X-Sync-Event\` | \`"ping"\` or \`"weekly-report-sync"\` |

---

## 2. Ping Payload (\`X-Sync-Event: ping\`)

\`\`\`json
{
  "event": "ping",
  "storeCode": "${storeCode}",
  "sentAt": "2027-01-02T06:00:00.000Z"
}
\`\`\`

Return \`200 OK\` with \`{ "ok": true }\` once signature, timestamp, and \`X-Sync-Store\` are verified (do not require \`X-Sync-Outlet\` on \`ping\`).

---

## 3. Multi-Outlet Weekly Sync Payload (\`X-Sync-Event: weekly-report-sync\`)

\`\`\`json
{
  "weekKey": "2026-W53",
  "outletCode": "main-branch",
  "manifest": {
    "storeName": "${storeName}",
    "storeCode": "${storeCode}",
    "branchName": "Main Pharmacy",
    "outletCode": "main-branch",
    "isMainOutlet": true,
    "weekKey": "2026-W53",
    "fromDate": "2026-12-28",
    "toDate": "2027-01-03",
    "publishedAt": "2027-01-02T06:00:05.000Z",
    "billingMode": "anonymized_lines",
    "inventoryFile": "inventory.csv",
    "billingFile": "billing.csv",
    "inventoryRows": 120,
    "billingRows": 45,
    "inventorySha256": "<64-char hex>",
    "billingSha256": "<64-char hex>"
  },
  "inventoryCsv": "...",
  "billingCsv": "..."
}
\`\`\`

---

## 4. Recommended Public Directory & Multi-Outlet \`manifest.json\` Shape

Store each outlet's files cleanly by \`outletCode\` and \`weekKey\`:

- \`/reports/<outletCode>/<weekKey>/inventory.csv\`
- \`/reports/<outletCode>/<weekKey>/billing.csv\`
- \`/reports/manifest.json\`:

\`\`\`json
{
  "storeName": "${storeName}",
  "storeCode": "${storeCode}",
  "outlets": [
    {
      "outletCode": "main-branch",
      "branchName": "Main Pharmacy",
      "isMainOutlet": true,
      "weeks": [
        { "weekKey": "2026-W53", "fromDate": "2026-12-28", "toDate": "2027-01-03", "inventoryFile": "inventory.csv", "billingFile": "billing.csv" }
      ]
    }
  ]
}
\`\`\`

---

## 5. Verification Checklist Before Writing Files

1. Read raw request body bytes BEFORE JSON parsing.
2. Reject requests older or newer than \`300\` seconds (\`abs(now - timestamp) > 300\`).
3. Verify \`X-Sync-Store\` matches \`${storeCode}\` in constant time.
4. Verify \`"sha256=" + hmac_sha256(secret, timestamp + "." + rawBody)\` in constant time.
5. On \`weekly-report-sync\`, enforce \`X-Sync-Outlet\` matches \`/^[a-z0-9][a-z0-9-]{0,63}$/\` and \`weekKey\` matches \`/^\\d{4}-W\\d{2}$/\` before constructing paths.
6. Verify SHA-256 of \`inventoryCsv\` matches \`manifest.inventorySha256\` and \`billingCsv\` matches \`manifest.billingSha256\`.
7. Write files atomically and serve CSVs with \`X-Content-Type-Options: nosniff\`.

---

## 6. Wix / Shopify / Closed Website Builders

1. **Dedicated Subdomain Edge Proxy (Recommended):** Deploy the Cloudflare Worker + R2 multi-outlet receiver on \`https://reports.<your-domain>\` and link or embed it from your Wix/Shopify site.
2. **Manual Download Fallback:** Use **Download All Outlets (ZIP)** or **Merged CSVs** in the control panel and upload them via your site CMS.
`;

  return {
    platformType: "custom_api",
    label: "Custom Backend / Wix & Shopify Guide",
    summary:
      "Language-agnostic HMAC webhook contract with multi-outlet headers (X-Sync-Outlet), manifest schema, and Cloudflare edge instructions.",
    endpointHint: "https://api.your-domain.in/webhooks/weekly-reports",
    steps: [
      "Implement POST endpoint verifying X-Sync-Timestamp (±300s), X-Sync-Store, HMAC-SHA256 X-Sync-Signature, and X-Sync-Outlet regex.",
      "Store files under <outletCode>/<weekKey>/ and upsert into manifest.json under outlets[] (keeping main outlet first).",
      "For Wix or Shopify stores, host the Cloudflare Worker + R2 receiver on reports.your-domain.in or upload downloaded multi-outlet exports manually.",
    ],
    files: [
      {
        filename: "WEBHOOK_SPEC.md",
        language: "md",
        description: "Complete multi-outlet universal webhook protocol & verification specification.",
        content: webhookSpecMd,
      },
    ],
  };
}
