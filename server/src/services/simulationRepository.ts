import { prisma } from '../db/prismaClient';
import { calculateMultiCarrierSimulation } from '../calculation/calculationEngine';
import {
  MultiCarrierSimulationInput,
  MultiCarrierSimulationOutput
} from '../calculation/types';
import { DEFAULT_SOURCE_OPERATOR } from '../config/currencyConfig';

/**
 * Non-destructive audit helper reporting legacy/incomplete simulation rows
 * (without mutating or deleting anything).
 */
export async function auditInvalidSimulations() {
  const incomplete = await prisma.commercialSimulation.findMany({
    where: {
      OR: [
        { destinationOperator: null },
        { destinationCountry: null },
        { name: { contains: 'Unknown Market' } }
      ]
    },
    select: {
      id: true,
      name: true,
      destinationCountry: true,
      destinationOperator: true,
      isSaved: true
    }
  });
  return { count: incomplete.length, records: incomplete };
}

/**
 * Fetch all simulations from database (strictly READ-ONLY — never deletes rows).
 */
export async function getAllSimulations(): Promise<MultiCarrierSimulationOutput[]> {
  const dbSimulations = await prisma.commercialSimulation.findMany({
    include: {
      carriers: {
        orderBy: { createdAt: 'asc' }
      }
    },
    orderBy: { createdAt: 'asc' }
  });

  return dbSimulations.map(sim => {
    const input: MultiCarrierSimulationInput = {
      id: sim.id,
      name: sim.name,
      description: sim.description || '',
      sourceOperator: sim.sourceOperator || DEFAULT_SOURCE_OPERATOR,
      destinationCountry: sim.destinationCountry || undefined,
      destinationOperator: sim.destinationOperator || undefined,
      isSaved: sim.isSaved ?? false,
      isApproved: sim.isApproved ?? false,
      dataProvenance: sim.isSaved ? 'SIMULATED' : 'MANUAL',
      outgoingMinutes: sim.outgoingMinutes,
      incomingMinutes: sim.incomingMinutes,
      outgoingRevenueRate: sim.outgoingRevenueRate,
      carriers: sim.carriers.map(c => ({
        id: c.id,
        carrierName: c.carrierName,
        outgoingShare: c.outgoingShare,
        incomingShare: c.incomingShare,
        incomingRevenueRate: c.incomingRevenueRate,
        outgoingCostRate: c.outgoingCostRate
      }))
    };
    return {
      ...calculateMultiCarrierSimulation(input),
      dataProvenance: sim.isSaved ? 'SIMULATED' : 'MANUAL'
    };
  });
}

/**
 * Get a single simulation by ID
 */
export async function getSimulationById(id: string): Promise<MultiCarrierSimulationOutput | null> {
  const sim = await prisma.commercialSimulation.findUnique({
    where: { id },
    include: {
      carriers: {
        orderBy: { createdAt: 'asc' }
      }
    }
  });

  if (!sim) return null;

  const input: MultiCarrierSimulationInput = {
    id: sim.id,
    name: sim.name,
    description: sim.description || '',
    sourceOperator: sim.sourceOperator || 'Mobily',
    destinationCountry: sim.destinationCountry || undefined,
    destinationOperator: sim.destinationOperator || undefined,
    isSaved: sim.isSaved ?? false,
    isApproved: sim.isApproved ?? false,
    dataProvenance: sim.isSaved ? 'SIMULATED' : 'MANUAL',
    outgoingMinutes: sim.outgoingMinutes,
    incomingMinutes: sim.incomingMinutes,
    outgoingRevenueRate: sim.outgoingRevenueRate,
    carriers: sim.carriers.map(c => ({
      id: c.id,
      carrierName: c.carrierName,
      outgoingShare: c.outgoingShare,
      incomingShare: c.incomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  };

  return calculateMultiCarrierSimulation(input);
}

/**
 * Create a new commercial simulation or update existing if operator simulation already exists
 */
export async function createSimulation(
  data: MultiCarrierSimulationInput
): Promise<MultiCarrierSimulationOutput> {
  const destinationCountry = data.destinationCountry?.trim() || null;
  const destinationOperator = data.destinationOperator?.trim() || null;
  const simName = data.name?.trim() || '';

  // Check if simulation for this operator corridor or name already exists
  let existing = null;
  if (destinationCountry && destinationOperator) {
    existing = await prisma.commercialSimulation.findFirst({
      where: {
        destinationCountry: { equals: destinationCountry },
        destinationOperator: { equals: destinationOperator }
      }
    });
  }
  if (!existing && simName) {
    existing = await prisma.commercialSimulation.findFirst({
      where: { name: simName }
    });
  }

  // If a simulation for this operator already exists, update it instead of creating a duplicate row
  if (existing) {
    return updateSimulation(existing.id, {
      ...data,
      destinationCountry: destinationCountry || existing.destinationCountry || undefined,
      destinationOperator: destinationOperator || existing.destinationOperator || undefined
    });
  }

  const count = await prisma.commercialSimulation.count();
  const nameToUse = simName || `Simulation ${count + 1}`;
  const description = data.description || '';
  const sourceOperator = data.sourceOperator || DEFAULT_SOURCE_OPERATOR;
  const isSaved = data.isSaved ?? false;
  const isApproved = data.isApproved ?? false;
  // Never silently substitute fabricated minutes or rates when caller passes 0 or omits fields
  const outgoingMinutes = Number(data.outgoingMinutes ?? 0);
  const incomingMinutes = Number(data.incomingMinutes ?? 0);
  const outgoingRevenueRate = Number(data.outgoingRevenueRate ?? 0);

  const carriers = Array.isArray(data.carriers) ? data.carriers : [];

  const newSim = await prisma.commercialSimulation.create({
    data: {
      name: nameToUse,
      description,
      sourceOperator,
      destinationCountry,
      destinationOperator,
      isSaved,
      isApproved,
      outgoingMinutes,
      incomingMinutes,
      outgoingRevenueRate,
      carriers: {
        create: carriers.map(c => ({
          carrierName: c.carrierName || 'Carrier',
          outgoingShare: Number(c.outgoingShare || 0),
          incomingShare: Number(c.incomingShare || 0),
          incomingRevenueRate: Number(c.incomingRevenueRate || 0),
          outgoingCostRate: Number(c.outgoingCostRate || 0)
        }))
      }
    },
    include: {
      carriers: {
        orderBy: { createdAt: 'asc' }
      }
    }
  });

  const input: MultiCarrierSimulationInput = {
    id: newSim.id,
    name: newSim.name,
    description: newSim.description || '',
    sourceOperator: newSim.sourceOperator || 'Mobily',
    destinationCountry: newSim.destinationCountry || undefined,
    destinationOperator: newSim.destinationOperator || undefined,
    isSaved: newSim.isSaved ?? false,
    isApproved: newSim.isApproved ?? false,
    dataProvenance: data.dataProvenance ?? (newSim.isSaved ? 'SIMULATED' : 'MANUAL'),
    outgoingMinutes: newSim.outgoingMinutes,
    incomingMinutes: newSim.incomingMinutes,
    outgoingRevenueRate: newSim.outgoingRevenueRate,
    carriers: newSim.carriers.map(c => ({
      id: c.id,
      carrierName: c.carrierName,
      outgoingShare: c.outgoingShare,
      incomingShare: c.incomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  };

  return calculateMultiCarrierSimulation(input);
}

/**
 * Update an existing simulation and its carrier inputs
 */
export async function updateSimulation(
  id: string,
  data: MultiCarrierSimulationInput
): Promise<MultiCarrierSimulationOutput> {
  const existing = await prisma.commercialSimulation.findUnique({ where: { id } });
  if (!existing) {
    const notFoundErr: any = new Error(`Simulation "${id}" not found.`);
    notFoundErr.statusCode = 404;
    throw notFoundErr;
  }

  const updatedSim = await prisma.$transaction(async (tx) => {
    // Delete existing carriers for this simulation
    await tx.simulationCarrierInput.deleteMany({
      where: { simulationId: id }
    });

    const carriers = data.carriers || [];

    // Update parent simulation record and recreate carrier records
    return await tx.commercialSimulation.update({
      where: { id },
      data: {
        name: data.name?.trim() || existing.name,
        description: data.description !== undefined ? data.description : existing.description,
        sourceOperator: data.sourceOperator || existing.sourceOperator || DEFAULT_SOURCE_OPERATOR,
        destinationCountry: data.destinationCountry !== undefined ? data.destinationCountry : existing.destinationCountry,
        destinationOperator: data.destinationOperator !== undefined ? data.destinationOperator : existing.destinationOperator,
        isSaved: data.isSaved !== undefined ? data.isSaved : existing.isSaved,
        isApproved: data.isApproved !== undefined ? data.isApproved : existing.isApproved,
        outgoingMinutes: Number(data.outgoingMinutes ?? existing.outgoingMinutes),
        incomingMinutes: Number(data.incomingMinutes ?? existing.incomingMinutes),
        outgoingRevenueRate: Number(data.outgoingRevenueRate ?? existing.outgoingRevenueRate),
        carriers: {
          create: carriers.map(c => ({
            carrierName: c.carrierName || 'Carrier',
            outgoingShare: Number(c.outgoingShare || 0),
            incomingShare: Number(c.incomingShare || 0),
            incomingRevenueRate: Number(c.incomingRevenueRate || 0),
            outgoingCostRate: Number(c.outgoingCostRate || 0)
          }))
        }
      },
      include: {
        carriers: {
          orderBy: { createdAt: 'asc' }
        }
      }
    });
  });

  const input: MultiCarrierSimulationInput = {
    id: updatedSim.id,
    name: updatedSim.name,
    description: updatedSim.description || '',
    sourceOperator: updatedSim.sourceOperator || 'Mobily',
    destinationCountry: updatedSim.destinationCountry || undefined,
    destinationOperator: updatedSim.destinationOperator || undefined,
    isSaved: updatedSim.isSaved ?? false,
    isApproved: updatedSim.isApproved ?? false,
    dataProvenance: data.dataProvenance ?? (updatedSim.isSaved ? 'SIMULATED' : 'MANUAL'),
    outgoingMinutes: updatedSim.outgoingMinutes,
    incomingMinutes: updatedSim.incomingMinutes,
    outgoingRevenueRate: updatedSim.outgoingRevenueRate,
    carriers: (updatedSim.carriers || []).map((c: any) => ({
      id: c.id,
      carrierName: c.carrierName,
      outgoingShare: c.outgoingShare,
      incomingShare: c.incomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  };

  return calculateMultiCarrierSimulation(input);
}

/**
 * Duplicate an existing simulation into a new independent simulation slot
 */
export async function duplicateSimulation(id: string): Promise<MultiCarrierSimulationOutput> {
  const existing = await prisma.commercialSimulation.findUnique({
    where: { id },
    include: { carriers: true }
  });

  if (!existing) {
    throw new Error('Simulation not found for duplication.');
  }

  return await createSimulation({
    name: `${existing.name} (Copy)`,
    description: existing.description || '',
    sourceOperator: existing.sourceOperator || 'Mobily',
    destinationCountry: existing.destinationCountry || undefined,
    destinationOperator: existing.destinationOperator || undefined,
    isSaved: existing.isSaved ?? false,
    outgoingMinutes: existing.outgoingMinutes,
    incomingMinutes: existing.incomingMinutes,
    outgoingRevenueRate: existing.outgoingRevenueRate,
    carriers: existing.carriers.map(c => ({
      carrierName: c.carrierName,
      outgoingShare: c.outgoingShare,
      incomingShare: c.incomingShare,
      incomingRevenueRate: c.incomingRevenueRate,
      outgoingCostRate: c.outgoingCostRate
    }))
  });
}

/**
 * Delete a simulation by ID
 */
export async function deleteSimulation(id: string): Promise<void> {
  const count = await prisma.commercialSimulation.count();
  if (count <= 1) {
    throw new Error('At least one commercial simulation must remain in the workspace.');
  }
  await prisma.commercialSimulation.delete({ where: { id } });
}
