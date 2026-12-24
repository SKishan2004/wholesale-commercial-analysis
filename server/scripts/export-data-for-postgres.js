/* eslint-disable no-console */
/**
 * Lossless SQLite -> JSON exporter for future PostgreSQL migration.
 * Reads all Prisma tables in dependency order without modifying source data.
 */
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

async function main() {
  const argIdx = process.argv.indexOf('--db');
  const dbUrl = argIdx >= 0 && process.argv[argIdx + 1]
    ? `file:${path.resolve(process.argv[argIdx + 1]).replace(/\\/g, '/')}`
    : process.env.DATABASE_URL;

  const prisma = new PrismaClient(dbUrl ? { datasources: { db: { url: dbUrl } } } : undefined);
  const outRoot = path.resolve(__dirname, '../backups');
  fs.mkdirSync(outRoot, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = path.join(outRoot, `postgres-export-${ts}.json`);

  const payload = {
    exportedAt: new Date().toISOString(),
    sourceProvider: 'SQLite',
    tables: {
      customer: await prisma.customer.findMany(),
      operator: await prisma.operator.findMany(),
      carrier: await prisma.carrier.findMany(),
      country: await prisma.country.findMany(),
      route: await prisma.route.findMany(),
      importJob: await prisma.importJob.findMany(),
      trafficCommercialRecord: await prisma.trafficCommercialRecord.findMany(),
      commercialSimulation: await prisma.commercialSimulation.findMany(),
      simulationCarrierInput: await prisma.simulationCarrierInput.findMany(),
      finalCommercialScenario: await prisma.finalCommercialScenario.findMany(),
      finalScenarioCarrierInput: await prisma.finalScenarioCarrierInput.findMany(),
      approvedCommercialDecision: await prisma.approvedCommercialDecision.findMany(),
      approvedCarrierAllocation: await prisma.approvedCarrierAllocation.findMany(),
      dataSourceConfig: await prisma.dataSourceConfig.findMany(),
      syncAttemptLog: await prisma.syncAttemptLog.findMany(),
      dataQualityAudit: await prisma.dataQualityAudit.findMany(),
      commercialRateHistory: await prisma.commercialRateHistory.findMany(),
      user: await prisma.user.findMany(),
      securityPolicy: await prisma.securityPolicy.findMany(),
      approvalRequest: await prisma.approvalRequest.findMany(),
      approvalEvent: await prisma.approvalEvent.findMany(),
      auditEvent: await prisma.auditEvent.findMany()
    }
  };

  await prisma.$disconnect();

  const counts = Object.fromEntries(Object.entries(payload.tables).map(([k, v]) => [k, v.length]));
  fs.writeFileSync(outFile, JSON.stringify({ ...payload, counts }, null, 2));
  console.log(JSON.stringify({ ok: true, outFile, counts }, null, 2));
}

main().catch(err => {
  console.error('❌ Export failed:', err.message);
  process.exit(1);
});
