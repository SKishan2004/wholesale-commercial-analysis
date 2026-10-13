import React, { useState, useEffect } from 'react';
import {
  Sliders,
  Plus,
  Trash2,
  Copy,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  DollarSign,
  Users,
  Building2,
  Edit3,
  Save,
  PieChart,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  Columns,
  Award,
  ShieldCheck,
  FileCheck,
  Globe,
  X,
  Search,
  ChevronDown,
  Check,
  ArrowLeft
} from 'lucide-react';
import { generateCountrySampleBaseline } from '../utils/sampleDataGenerator';
import { SimulationComparisonMatrix } from './SimulationComparisonMatrix';
import { FinalScenarioWorkspace, FinalScenarioModel } from './FinalScenarioWorkspace';
import { FinalDecisionApprovalPage } from './FinalDecisionApprovalPage';
import { ApprovalHistoryWorkspace } from './ApprovalHistoryWorkspace';
import { SimulationVisualizations } from './SimulationVisualizations';
import { safeParseJson } from '../utils/apiUtils';

export interface CarrierInput {
  id?: string;
  carrierName: string;
  outgoingShare: number;
  incomingShare: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
}

export interface CarrierResult {
  id?: string;
  carrierName: string;
  outgoingSharePct: number;
  incomingSharePct: number;
  incomingRevenueRate: number;
  outgoingCostRate: number;
  calculatedOutgoingTraffic: number;
  calculatedIncomingTraffic: number;
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  profitMarginPct: number;
}

export interface SimulationValidation {
  isValid: boolean;
  totalOutgoingSharePct: number;
  totalIncomingSharePct: number;
  isOutgoingShare100: boolean;
  isIncomingShare100: boolean;
  errors: string[];
  warnings: string[];
}

export interface SimulationModel {
  id?: string;
  name: string;
  description?: string;
  outgoingMinutes: number;
  incomingMinutes: number;
  outgoingRevenueRate: number;
  validation: SimulationValidation;
  carrierResults: CarrierResult[];
  totals: {
    totalIncomingTraffic: number;
    totalOutgoingTraffic: number;
    totalIncomingRevenue: number;
    totalSubscriberRevenue: number;
    totalRevenue: number;
    totalWholesaleCost: number;
    totalCost: number;
    netProfit: number;
    profitMarginPct: number;
  };
}

export interface SimulationContext {
  country?: string;
  operator?: string;
  destinationCountry?: string;
  destinationOperator?: string;
  sourceOperator?: string;
  carrier?: string;
  sourceOperatorData?: any;
  destOperatorData?: any;
}

export interface CarrierSimulationWorkspaceProps {
  selectedContext?: SimulationContext | null;
  onClearContext?: () => void;
}

export const CarrierSimulationWorkspace: React.FC<CarrierSimulationWorkspaceProps> = ({
  selectedContext,
  onClearContext
}) => {
  const [simulations, setSimulations] = useState<SimulationModel[]>([]);
  const [activeSimIndex, setActiveSimIndex] = useState<number>(0);
  const [activeFinalScenario, setActiveFinalScenario] = useState<FinalScenarioModel | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<
    'simulator' | 'visualizations' | 'comparison' | 'final' | 'decision' | 'history'
  >('simulator');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Local draft state for active simulation inputs (defaults to 0 for fresh start)
  const [draftName, setDraftName] = useState<string>('');
  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [draftOutgoingMins, setDraftOutgoingMins] = useState<number>(0);
  const [draftIncomingMins, setDraftIncomingMins] = useState<number>(0);
  const [draftOutgoingRevRate, setDraftOutgoingRevRate] = useState<number>(0);
  const [draftCarriers, setDraftCarriers] = useState<CarrierInput[]>([]);

  const [isAddSimModalOpen, setIsAddSimModalOpen] = useState<boolean>(false);
  const [isConfirmClearAllOpen, setIsConfirmClearAllOpen] = useState<boolean>(false);
  const [isConfirmResetOpen, setIsConfirmResetOpen] = useState<boolean>(false);
  const [mnoCountries, setMnoCountries] = useState<any[]>([]);
  const [modalSelectedCountry, setModalSelectedCountry] = useState<any | null>(null);
  const [modalCountrySearch, setModalCountrySearch] = useState<string>('');
  const [modalCountryDropdownOpen, setModalCountryDropdownOpen] = useState<boolean>(false);
  const modalDropdownRef = React.useRef<HTMLDivElement>(null);

  // Fetch MNO dataset when Add Simulation modal is opened
  useEffect(() => {
    if (isAddSimModalOpen && mnoCountries.length === 0) {
      fetch('/api/mno/countries')
        .then((res) => res.json())
        .then((data) => {
          if (data.countries && data.countries.length > 0) {
            const sorted = [...data.countries].sort((a: any, b: any) =>
              a.country.localeCompare(b.country)
            );
            setMnoCountries(sorted);
            if (!modalSelectedCountry) {
              setModalSelectedCountry(sorted[0]);
            }
          }
        })
        .catch((err) => console.error('Failed to load MNO countries for modal:', err));
    }
  }, [isAddSimModalOpen]);

  // Create new simulation from Modal selection (Country + Operator)
  const handleCreateSimulationFromModal = async (countryName: string, operatorName: string) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const scenarioName = operatorName === 'Overall'
        ? `Mobily → All Operators (${countryName.toUpperCase()})`
        : `Mobily → ${operatorName} (${countryName})`;

      // 1. Check if simulation for this operator already exists in active workspace
      const existingIdx = simulations.findIndex(
        (s) =>
          ((s as any).destinationCountry === countryName && (s as any).destinationOperator === operatorName) ||
          s.name === scenarioName
      );

      if (existingIdx >= 0) {
        setActiveSimIndex(existingIdx);
        loadSimulationToDraft(simulations[existingIdx]);
        setIsAddSimModalOpen(false);
        setSuccessMsg(`✓ Switched to simulation for ${scenarioName}`);
        setTimeout(() => setSuccessMsg(null), 3000);
        return;
      }

      // 2. Check if simulation for this operator already exists in database
      const dbRes = await fetch('/api/simulations');
      const dbData = await safeParseJson(dbRes, { simulations: [] });
      const dbExisting = (dbData.simulations || []).find(
        (s: any) =>
          (s.destinationCountry === countryName && s.destinationOperator === operatorName) ||
          s.name === scenarioName
      );

      if (dbExisting) {
        const updatedList = [...simulations, dbExisting];
        setSimulations(updatedList);
        const newIndex = updatedList.length - 1;
        setActiveSimIndex(newIndex);
        loadSimulationToDraft(dbExisting);
        setIsAddSimModalOpen(false);
        setSuccessMsg(`✓ Opened saved simulation for Mobily → ${operatorName} (${countryName})`);
        setTimeout(() => setSuccessMsg(null), 3000);
        return;
      }

      // 3. Otherwise create a new simulation for this operator
      let initialCarriers: CarrierInput[] = [];
      let initOutMins = 25000;
      let initIncMins = 35000;
      let initOutRevRate = 0.50;

      try {
        const mnoRes = await fetch('/api/mno/countries');
        const mnoData = await safeParseJson(mnoRes, { countries: [] });
        const matchedCountry = (mnoData.countries || []).find(
          (c: any) => c.country.toLowerCase() === countryName.toLowerCase()
        );
        if (matchedCountry && matchedCountry.operators && matchedCountry.operators.length > 0) {
          const sampleBase = generateCountrySampleBaseline(countryName, matchedCountry.operators);
          initOutMins = sampleBase.totalOutgoingMinutes;
          initIncMins = sampleBase.totalIncomingMinutes;
          initOutRevRate = sampleBase.outgoingRevenueRate;

          if (operatorName === 'Overall') {
            initialCarriers = sampleBase.operators.map((op) => ({
              carrierName: op.operatorName,
              outgoingShare: op.outgoingShare,
              incomingShare: op.incomingShare,
              incomingRevenueRate: op.incomingRevenueRate,
              outgoingCostRate: op.outgoingCostRate
            }));
          } else {
            const matchOp = sampleBase.operators.find(
              op => op.operatorName.trim().toLowerCase() === operatorName.trim().toLowerCase()
            );
            initialCarriers = [
              {
                carrierName: operatorName,
                outgoingShare: 100,
                incomingShare: 100,
                incomingRevenueRate: matchOp ? matchOp.incomingRevenueRate : 0.50,
                outgoingCostRate: matchOp ? matchOp.outgoingCostRate : 0.70
              }
            ];
          }
        }
      } catch (err) {
        console.error('Failed to resolve sample baseline for simulation creation:', err);
      }

      if (initialCarriers.length === 0) {
        const initialCarrierName = operatorName && operatorName !== 'Overall' ? operatorName : 'Mobily';
        initialCarriers = [
          { carrierName: initialCarrierName, outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.50, outgoingCostRate: 0.70 }
        ];
      }

      const res = await fetch('/api/simulations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: scenarioName,
          sourceOperator: 'Mobily',
          destinationCountry: countryName,
          destinationOperator: operatorName,
          outgoingMinutes: initOutMins,
          incomingMinutes: initIncMins,
          outgoingRevenueRate: initOutRevRate,
          isSaved: true,
          carriers: initialCarriers
        })
      });

      if (!res.ok) {
        const errData = await safeParseJson(res, {});
        throw new Error(errData.error || 'Failed to create simulation');
      }

      const data = await safeParseJson(res, {});
      const newSim = data.simulation;
      if (isAddSimModalOpen) {
        const updatedList = [...simulations, newSim];
        setSimulations(updatedList);
        const newIndex = updatedList.length - 1;
        setActiveSimIndex(newIndex);
      } else {
        setSimulations([newSim]);
        setActiveSimIndex(0);
      }
      loadSimulationToDraft(newSim);
      setIsAddSimModalOpen(false);
      window.dispatchEvent(new Event('simulationSaved'));
      setSuccessMsg(`✓ Created simulation for Mobily → ${operatorName} (${countryName})!`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error creating simulation.');
    } finally {
      setSaving(false);
    }
  };

  // Save active simulation changes
  const handleSaveSimulation = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const destCountry = (activeSim as any)?.destinationCountry || selectedContext?.destinationCountry || selectedContext?.country || '';
      const destOp = (activeSim as any)?.destinationOperator || selectedContext?.destinationOperator || selectedContext?.operator || '';

      const method = activeSim?.id ? 'PUT' : 'POST';
      const endpoint = activeSim?.id ? `/api/simulations/${activeSim.id}` : '/api/simulations';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draftName || activeSim?.name || `Mobily → ${destOp || 'Carrier'} (${destCountry || 'Market'})`,
          sourceOperator: 'Mobily',
          destinationCountry: destCountry,
          destinationOperator: destOp,
          isSaved: true,
          outgoingMinutes: draftOutgoingMins,
          incomingMinutes: draftIncomingMins,
          outgoingRevenueRate: draftOutgoingRevRate,
          carriers: draftCarriers
        })
      });

      if (!res.ok) {
        const errData = await safeParseJson(res, {});
        throw new Error(errData.error || 'Failed to save simulation');
      }

      const data = await safeParseJson(res, {});
      if (data?.simulation) {
        setSimulations((prev) => {
          if (activeSim?.id) {
            return prev.map((s, idx) => (idx === activeSimIndex ? data.simulation : s));
          } else {
            const copy = [...prev];
            if (copy[activeSimIndex]) copy[activeSimIndex] = data.simulation;
            else copy.push(data.simulation);
            return copy;
          }
        });
      }
      setIsEditingName(false);
      window.dispatchEvent(new Event('simulationSaved'));
      setSuccessMsg('✓ Simulation saved in "Saved Operator Simulations" page!');
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error saving simulation.');
    } finally {
      setSaving(false);
    }
  };

  // Fetch active final scenario on mount without pre-filling tab workspace with old sessions
  const fetchSimulations = async () => {
    setLoading(true);
    try {
      const finalRes = await fetch('/api/final-scenario');
      const finalData = await safeParseJson(finalRes, { finalScenario: null });

      if (finalData.finalScenario) {
        setActiveFinalScenario(finalData.finalScenario);
      }
    } catch (err) {
      console.error('Failed to load commercial simulations:', err);
    } finally {
      setLoading(false);
    }
  };

  // Helper to open separate scenario tabs for all destination operators in a country
  const handleOpenAllOperatorsForCountry = async (countryName: string) => {
    try {
      setLoading(true);
      const [mnoRes, simRes] = await Promise.all([
        fetch('/api/mno/countries'),
        fetch('/api/simulations')
      ]);

      const mnoData = await safeParseJson(mnoRes, { countries: [] });
      const simData = await safeParseJson(simRes, { simulations: [] });

      const matchedCountry = (mnoData.countries || []).find(
        (c: any) => c.country.toLowerCase() === countryName.toLowerCase()
      );

      if (!matchedCountry || !matchedCountry.operators || matchedCountry.operators.length === 0) {
        return;
      }

      const sampleBase = generateCountrySampleBaseline(countryName, matchedCountry.operators);
      const existingDbSims: SimulationModel[] = simData.simulations || [];

      // For each operator in country, resolve saved simulation or create initial baseline simulation payload
      const loadedSims: SimulationModel[] = [];

      for (const op of matchedCountry.operators) {
        const scenarioName = `Mobily → ${op.operatorName} (${countryName})`;
        
        let savedMatch = existingDbSims.find(s =>
          (s as any).destinationCountry?.trim().toLowerCase() === countryName.trim().toLowerCase() &&
          (s as any).destinationOperator?.trim().toLowerCase() === op.operatorName.trim().toLowerCase()
        );

        if (savedMatch) {
          loadedSims.push(savedMatch);
        } else {
          const matchOp = sampleBase.operators.find(
            s => s.operatorName.trim().toLowerCase() === op.operatorName.trim().toLowerCase()
          );

          const initCarriers = [
            {
              carrierName: op.operatorName,
              outgoingShare: 100,
              incomingShare: 100,
              incomingRevenueRate: matchOp ? matchOp.incomingRevenueRate : 0.50,
              outgoingCostRate: matchOp ? matchOp.outgoingCostRate : 0.70
            }
          ];

          const postRes = await fetch('/api/simulations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: scenarioName,
              sourceOperator: 'Mobily',
              destinationCountry: countryName,
              destinationOperator: op.operatorName,
              outgoingMinutes: sampleBase.totalOutgoingMinutes,
              incomingMinutes: sampleBase.totalIncomingMinutes,
              outgoingRevenueRate: matchOp ? matchOp.outgoingRevenueRate : sampleBase.outgoingRevenueRate,
              isSaved: true,
              carriers: initCarriers
            })
          });

          if (postRes.ok) {
            const postData = await safeParseJson(postRes, {});
            if (postData.simulation) {
              loadedSims.push(postData.simulation);
            }
          }
        }
      }

      if (loadedSims.length > 0) {
        // Set workspace scenario tabs to ONLY the loaded destination operators for this action
        setSimulations(loadedSims);
        setActiveSimIndex(0);
        loadSimulationToDraft(loadedSims[0]);
      }
    } catch (err) {
      console.error('Error opening all operator simulations for country:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSimulations();
  }, []);

  // Update simulation draft state when selectedContext changes
  useEffect(() => {
    if (selectedContext) {
      const country = selectedContext.destinationCountry || selectedContext.country || '';
      const operator = selectedContext.destinationOperator || selectedContext.operator || '';

      if (operator === 'OPEN_ALL' || (selectedContext as any).openAllOperators) {
        handleOpenAllOperatorsForCountry(country);
        return;
      }

      if (country && operator) {
        const scenarioName = operator === 'Overall'
          ? `Mobily → All Operators (${country.toUpperCase()})`
          : `Mobily → ${operator} (${country})`;

        // Check database for saved simulation or create fresh single-operator tab
        fetch('/api/simulations')
          .then(res => res.json())
          .then(data => {
            const savedMatch = (data.simulations || []).find((s: any) =>
              ((selectedContext as any).simId && s.id === (selectedContext as any).simId) ||
              ((s.destinationCountry === country && s.destinationOperator === operator) || s.name === scenarioName)
            );

            if (savedMatch) {
              setSimulations([savedMatch]);
              setActiveSimIndex(0);
              loadSimulationToDraft(savedMatch);
            } else {
              // Create simulation for this operator
              handleCreateSimulationFromModal(country, operator);
            }
          })
          .catch(e => console.error('Error matching selectedContext simulation:', e));
      }
    }
  }, [selectedContext]);

  // Populate local input draft state when switching active simulation
  const loadSimulationToDraft = (sim: SimulationModel) => {
    setDraftName(sim.name);
    setDraftOutgoingMins(sim.outgoingMinutes);
    setDraftIncomingMins(sim.incomingMinutes);
    setDraftOutgoingRevRate(sim.outgoingRevenueRate);

    const destOp = (sim as any).destinationOperator && (sim as any).destinationOperator !== 'Overall'
      ? (sim as any).destinationOperator
      : null;

    // Map carrier results or inputs
    let mappedCarriers = sim.carrierResults?.map(c => {
      let name = c.carrierName;
      if (destOp && (name === 'Carrier 1' || name === 'Carrier A' || name === 'Mobily' || name === 'Carrier')) {
        name = destOp;
      }
      return {
        id: c.id,
        carrierName: name,
        outgoingShare: c.outgoingSharePct,
        incomingShare: c.incomingSharePct,
        incomingRevenueRate: c.incomingRevenueRate,
        outgoingCostRate: c.outgoingCostRate
      };
    }) || [];

    // Clean up legacy Carrier 1 / Carrier 2 defaults from old database entries
    if (destOp && mappedCarriers.length === 2 && 
        (mappedCarriers[0].carrierName === 'Mobily' || mappedCarriers[0].carrierName === 'Carrier 1' || mappedCarriers[0].carrierName === 'Carrier A') && 
        (mappedCarriers[1].carrierName === 'Carrier 2' || mappedCarriers[1].carrierName === 'Carrier B')) {
      mappedCarriers = [{
        id: mappedCarriers[0].id,
        carrierName: destOp,
        outgoingShare: 100,
        incomingShare: 100,
        incomingRevenueRate: mappedCarriers[0].incomingRevenueRate || 0.50,
        outgoingCostRate: mappedCarriers[0].outgoingCostRate || 0.70
      }];
    }

    if (mappedCarriers.length === 0 && (sim as any).destinationOperator === 'Overall' && (sim as any).destinationCountry) {
      const countryName = (sim as any).destinationCountry;
      fetch('/api/mno/countries')
        .then(res => res.json())
        .then(data => {
          const matchedCountry = (data.countries || []).find(
            (c: any) => c.country.toLowerCase() === countryName.toLowerCase()
          );
          if (matchedCountry && matchedCountry.operators && matchedCountry.operators.length > 0) {
            const sampleBase = generateCountrySampleBaseline(countryName, matchedCountry.operators);
            const overallCarriers = sampleBase.operators.map((op) => ({
              carrierName: op.operatorName,
              outgoingShare: op.outgoingShare,
              incomingShare: op.incomingShare,
              incomingRevenueRate: op.incomingRevenueRate,
              outgoingCostRate: op.outgoingCostRate
            }));
            setDraftCarriers(overallCarriers);
          }
        })
        .catch(err => console.error('Error loading operators for overall draft:', err));
    }

    const fallbackCarrierName = (sim as any).destinationOperator && (sim as any).destinationOperator !== 'Overall'
      ? (sim as any).destinationOperator
      : 'Mobily';

    setDraftCarriers(mappedCarriers.length > 0 ? mappedCarriers : [
      { carrierName: fallbackCarrierName, outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.50, outgoingCostRate: 0.70 }
    ]);
  };

  const activeSim = simulations[activeSimIndex];

  // Recalculate local calculation real-time preview and auto-save changes
  const triggerLocalRecalculate = async (
    outgoingMinutes: number,
    incomingMinutes: number,
    outgoingRevenueRate: number,
    carriers: CarrierInput[]
  ) => {
    const destCountry = (activeSim as any)?.destinationCountry || selectedContext?.destinationCountry || selectedContext?.country || '';
    const destOp = (activeSim as any)?.destinationOperator || selectedContext?.destinationOperator || selectedContext?.operator || '';

    try {
      const res = await fetch('/api/simulation/multi-carrier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeSim?.id,
          name: draftName || activeSim?.name || `Mobily → ${destOp} (${destCountry})`,
          sourceOperator: 'Mobily',
          destinationCountry: destCountry,
          destinationOperator: destOp,
          outgoingMinutes,
          incomingMinutes,
          outgoingRevenueRate,
          carriers
        })
      });
      const updatedSim: SimulationModel = await safeParseJson(res, null);

      // Update in local state list without waiting for full reload
      setSimulations(prev => {
        const copy = [...prev];
        if (copy[activeSimIndex]) {
          copy[activeSimIndex] = updatedSim;
        }
        return copy;
      });

      // Auto-save simulation to database
      if (activeSim?.id) {
        fetch(`/api/simulations/${activeSim.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draftName || activeSim.name,
            sourceOperator: 'Mobily',
            destinationCountry: destCountry,
            destinationOperator: destOp,
            isSaved: true,
            outgoingMinutes,
            incomingMinutes,
            outgoingRevenueRate,
            carriers
          })
        }).then(() => {
          window.dispatchEvent(new Event('simulationSaved'));
        }).catch(e => console.error('Auto-save PUT error:', e));
      } else if (destOp && destCountry) {
        fetch('/api/simulations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draftName || `Mobily → ${destOp} (${destCountry})`,
            sourceOperator: 'Mobily',
            destinationCountry: destCountry,
            destinationOperator: destOp,
            isSaved: true,
            outgoingMinutes,
            incomingMinutes,
            outgoingRevenueRate,
            carriers
          })
        }).then(r => r.json()).then(d => {
          if (d.simulation) {
            setSimulations(prev => {
              const existingIdx = prev.findIndex(s => s.id === d.simulation.id ||
                ((s as any).destinationCountry === destCountry && (s as any).destinationOperator === destOp));
              if (existingIdx >= 0) {
                const copy = [...prev];
                copy[existingIdx] = d.simulation;
                return copy;
              }
              return [...prev, d.simulation];
            });
            window.dispatchEvent(new Event('simulationSaved'));
          }
        }).catch(e => console.error('Auto-save POST error:', e));
      }
    } catch (err) {
      console.error('Real-time recalculation error:', err);
    }
  };

  // Switch simulation tab
  const handleSelectSimTab = (index: number) => {
    if (index >= 0 && index < simulations.length) {
      setActiveSimIndex(index);
      loadSimulationToDraft(simulations[index]);
      setIsEditingName(false);
    }
  };

  // Add Carrier
  const handleAddCarrier = () => {
    const newCarrier: CarrierInput = {
      carrierName: `Carrier ${draftCarriers.length + 1}`,
      outgoingShare: 0,
      incomingShare: 0,
      incomingRevenueRate: 0.50,
      outgoingCostRate: 0.70
    };
    const updated = [...draftCarriers, newCarrier];
    setDraftCarriers(updated);
    triggerLocalRecalculate(draftOutgoingMins, draftIncomingMins, draftOutgoingRevRate, updated);
  };

  // Remove Carrier
  const handleRemoveCarrier = (idx: number) => {
    if (draftCarriers.length <= 1) return;
    const updated = draftCarriers.filter((_, i) => i !== idx);
    setDraftCarriers(updated);
    triggerLocalRecalculate(draftOutgoingMins, draftIncomingMins, draftOutgoingRevRate, updated);
  };

  // Handle carrier field change
  const handleCarrierChange = (idx: number, field: keyof CarrierInput, val: any) => {
    const updated = draftCarriers.map((c, i) => {
      if (i === idx) {
        return { ...c, [field]: val };
      }
      return c;
    });
    setDraftCarriers(updated);
    triggerLocalRecalculate(draftOutgoingMins, draftIncomingMins, draftOutgoingRevRate, updated);
  };

  // Handle baseline traffic changes
  const handleTrafficParamChange = (field: 'outgoingMinutes' | 'incomingMinutes' | 'outgoingRevenueRate', val: number) => {
    let outMins = draftOutgoingMins;
    let incMins = draftIncomingMins;
    let outRevRate = draftOutgoingRevRate;

    if (field === 'outgoingMinutes') {
      outMins = val;
      setDraftOutgoingMins(val);
    } else if (field === 'incomingMinutes') {
      incMins = val;
      setDraftIncomingMins(val);
    } else if (field === 'outgoingRevenueRate') {
      outRevRate = val;
      setDraftOutgoingRevRate(val);
    }

    triggerLocalRecalculate(outMins, incMins, outRevRate, draftCarriers);
  };

  // Create new Simulation
  const handleCreateNewSimulation = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/simulations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Simulation ${simulations.length + 1}`,
          sourceOperator: 'Mobily',
          outgoingMinutes: 25000,
          incomingMinutes: 35000,
          outgoingRevenueRate: 0.50,
          carriers: [
            { carrierName: 'Mobily', outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.50, outgoingCostRate: 0.70 }
          ]
        })
      });

      if (!res.ok) {
        const errData = await safeParseJson(res, {});
        throw new Error(errData.error || 'Failed to create simulation');
      }

      const data = await safeParseJson(res, {});
      const updatedList = [...simulations, data.simulation];
      setSimulations(updatedList);
      const newIndex = updatedList.length - 1;
      setActiveSimIndex(newIndex);
      loadSimulationToDraft(data.simulation);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error creating simulation.');
    } finally {
      setSaving(false);
    }
  };

  // Duplicate active simulation
  const handleDuplicateSimulation = async () => {
    if (!activeSim?.id) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/simulations/${activeSim.id}/duplicate`, {
        method: 'POST'
      });

      if (!res.ok) {
        const errData = await safeParseJson(res, {});
        throw new Error(errData.error || 'Failed to duplicate simulation');
      }

      const data = await safeParseJson(res, {});
      const updatedList = [...simulations, data.simulation];
      setSimulations(updatedList);
      const newIndex = updatedList.length - 1;
      setActiveSimIndex(newIndex);
      loadSimulationToDraft(data.simulation);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error duplicating simulation.');
    } finally {
      setSaving(false);
    }
  };

  // Remove simulation tab from workspace scenarios bar (keeps it saved in database / Saved Operator Simulations)
  const handleRemoveSimulationFromWorkspace = async (idxToRemove?: number) => {
    const targetIdx = idxToRemove !== undefined ? idxToRemove : activeSimIndex;
    const targetSim = simulations[targetIdx];
    if (!targetSim) return;

    setSaving(true);
    setErrorMsg(null);
    try {
      if (targetSim.id) {
        const destCountry = (targetSim as any).destinationCountry || '';
        const destOp = (targetSim as any).destinationOperator || '';
        await fetch(`/api/simulations/${targetSim.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: draftName || targetSim.name,
            sourceOperator: 'Mobily',
            destinationCountry: destCountry,
            destinationOperator: destOp,
            isSaved: true,
            outgoingMinutes: targetIdx === activeSimIndex ? draftOutgoingMins : targetSim.outgoingMinutes,
            incomingMinutes: targetIdx === activeSimIndex ? draftIncomingMins : targetSim.incomingMinutes,
            outgoingRevenueRate: targetIdx === activeSimIndex ? draftOutgoingRevRate : targetSim.outgoingRevenueRate,
            carriers: targetIdx === activeSimIndex ? draftCarriers : (targetSim.carrierResults || [])
          })
        });
      }

      const updatedList = simulations.filter((_, idx) => idx !== targetIdx);
      setSimulations(updatedList);
      const newIndex = Math.max(0, targetIdx - 1);
      setActiveSimIndex(newIndex);
      if (updatedList.length > 0) {
        loadSimulationToDraft(updatedList[newIndex]);
      }
      setSuccessMsg('✓ Tab removed. Simulation saved in "Saved Operator Simulations" tab!');
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Error removing scenario tab:', err);
    } finally {
      setSaving(false);
    }
  };

  // Reset to Manager Baseline Example with Confirmation Modal
  const handleResetToManagerBaseline = () => {
    setIsConfirmResetOpen(true);
  };

  const confirmResetToBaseline = () => {
    setIsConfirmResetOpen(false);
    setDraftOutgoingMins(25000);
    setDraftIncomingMins(35000);
    setDraftOutgoingRevRate(0.50);
    const destOp = (activeSim as any)?.destinationOperator && (activeSim as any)?.destinationOperator !== 'Overall'
      ? (activeSim as any).destinationOperator
      : 'Mobily';
    const baselineCarriers: CarrierInput[] = [
      { carrierName: destOp, outgoingShare: 100, incomingShare: 100, incomingRevenueRate: 0.50, outgoingCostRate: 0.70 }
    ];
    setDraftCarriers(baselineCarriers);
    triggerLocalRecalculate(25000, 35000, 0.50, baselineCarriers);
    setSuccessMsg('✓ Simulation reset to baseline values.');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  // Clear All Simulations with Confirmation Modal
  const handleClearAllSimulations = () => {
    setIsConfirmClearAllOpen(true);
  };

  const confirmClearAllSimulations = async () => {
    setIsConfirmClearAllOpen(false);
    setSaving(true);
    try {
      // Delete all saved simulations from backend
      const dbRes = await fetch('/api/simulations');
      const dbData = await safeParseJson(dbRes, { simulations: [] });
      for (const sim of (dbData.simulations || [])) {
        if (sim.id) {
          await fetch(`/api/simulations/${sim.id}`, { method: 'DELETE' }).catch(() => { });
        }
      }

      setSimulations([]);
      setActiveSimIndex(0);
      setDraftName('');
      setDraftOutgoingMins(0);
      setDraftIncomingMins(0);
      setDraftOutgoingRevRate(0);
      setDraftCarriers([]);
      if (onClearContext) {
        onClearContext();
      }
      setSuccessMsg('✓ All simulations cleared successfully.');
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Error clearing simulations:', err);
    } finally {
      setSaving(false);
    }
  };

  // Apply selected context (Country + Operator / Route) to active simulation
  const handleApplyContextToSimulation = () => {
    if (!selectedContext) return;
    const srcOp = selectedContext.operator || 'Source Operator';
    const destOp = selectedContext.carrier || selectedContext.destinationCountry || 'Partner Carrier';
    const newName = `${srcOp} (${selectedContext.country || 'Saudi'}) ↔ ${destOp} Corridor`;
    setDraftName(newName);

    const updatedCarriers: CarrierInput[] = [
      {
        id: draftCarriers[0]?.id,
        carrierName: `${srcOp} (${selectedContext.country || 'Saudi'})`,
        outgoingShare: 60,
        incomingShare: 50,
        incomingRevenueRate: 0.50,
        outgoingCostRate: 0.70
      },
      {
        id: draftCarriers[1]?.id,
        carrierName: `${destOp} (${selectedContext.destinationCountry || 'Partner'})`,
        outgoingShare: 40,
        incomingShare: 50,
        incomingRevenueRate: 0.40,
        outgoingCostRate: 0.60
      }
    ];

    setDraftCarriers(updatedCarriers);
    triggerLocalRecalculate(draftOutgoingMins, draftIncomingMins, draftOutgoingRevRate, updatedCarriers);
  };

  // Copy specified simulation into Final Scenario
  const handleCopySimulationToFinalScenario = async (simId: string) => {
    try {
      const res = await fetch(`/api/final-scenario/copy-from-simulation/${simId}`, {
        method: 'POST'
      });
      const data = await safeParseJson(res, {});
      if (data.finalScenario) {
        setActiveFinalScenario(data.finalScenario);
      }
    } catch (err) {
      console.error('Error copying simulation to final scenario:', err);
    }
    setWorkspaceMode('final');
  };

  // Totals verification metrics for incoming and outgoing shares
  const outShareSum = draftCarriers.reduce((acc, c) => acc + (Number(c.outgoingShare) || 0), 0);
  const incShareSum = draftCarriers.reduce((acc, c) => acc + (Number(c.incomingShare) || 0), 0);
  const isOut100 = Math.abs(outShareSum - 100) < 0.01;
  const isInc100 = Math.abs(incShareSum - 100) < 0.01;

  if (loading) {
    return (
      <div className="card-panel rounded-2xl p-12 text-center bg-white border border-slate-200 shadow-sm my-6">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent mb-3"></div>
        <p className="text-sm font-semibold text-slate-600">Loading Commercial Simulation Workspace...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Simulation Workspace Header Bar with Back to Operators Button */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onClearContext && (
            <button
              type="button"
              onClick={onClearContext}
              className="py-2 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black rounded-xl transition-all flex items-center gap-2 cursor-pointer shadow-2xs border border-slate-200"
            >
              <ArrowLeft className="w-4 h-4 text-blue-600" />
              <span>← Back to Operators</span>
            </button>
          )}

          <div>
            <span className="text-[10px] font-extrabold text-blue-600 uppercase tracking-wider block">
              Active Commercial Simulation
            </span>
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              {draftName || activeSim?.name || 'Mobily Wholesale Corridor'}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-extrabold text-blue-900 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            Source: Mobily
          </span>
        </div>
      </div>

      {/* Workspace Sub-Navigation Mode Bar - Clean Underline Tabs with Parallel Action Buttons */}
      <div className="border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <nav className="flex space-x-6 -mb-px overflow-x-auto">
          <button
            onClick={() => setWorkspaceMode('simulator')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'simulator'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <Sliders className="w-4 h-4" />
            Simulator ({simulations.length})
          </button>

          <button
            onClick={() => setWorkspaceMode('visualizations')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'visualizations'
              ? 'border-purple-600 text-purple-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <PieChart className="w-4 h-4" />
            Visualizations
          </button>


          <button
            onClick={() => setWorkspaceMode('comparison')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'comparison'
              ? 'border-blue-600 text-blue-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <Columns className="w-4 h-4" />
            Comparison Matrix
          </button>

          <button
            onClick={() => setWorkspaceMode('final')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'final'
              ? 'border-amber-600 text-amber-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <Award className="w-4 h-4" />
            Final Scenario
          </button>

          <button
            onClick={() => setWorkspaceMode('decision')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'decision'
              ? 'border-emerald-600 text-emerald-600'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Final Decision & Approval
          </button>

          <button
            onClick={() => setWorkspaceMode('history')}
            className={`py-3 px-1 border-b-2 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer ${workspaceMode === 'history'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
              }`}
          >
            <FileCheck className="w-4 h-4" />
            Approval History
          </button>
        </nav>

        {/* Global Action Bar Parallel to Tabs */}
        <div className="flex items-center gap-2 pb-2">
          <button
            onClick={handleResetToManagerBaseline}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 transition-all cursor-pointer shadow-2xs"
            title="Reset active simulation to manager baseline sample"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" /> Reset Baseline
          </button>

          <button
            onClick={handleSaveSimulation}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition-all shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Simulation'}</span>
          </button>
        </div>
      </div>

      {/* Success notification if any */}
      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between shadow-2xs">
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-600 font-bold hover:text-emerald-900">Dismiss</button>
        </div>
      )}

      {/* Error alert if any */}
      {errorMsg && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="text-rose-500 font-bold hover:text-rose-800">Dismiss</button>
        </div>
      )}

      {/* MODE 1: Carrier Allocation Simulator */}
      {workspaceMode === 'simulator' && (
        <>
          {/* Scenario Selector Bar - Sleek Segment Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Scenarios:</span>
              {simulations.length === 0 ? (
                <span className="text-xs font-medium text-slate-400 italic">No active scenarios</span>
              ) : (
                <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1 flex-wrap">
                  {simulations.map((sim, index) => {
                    const isActive = index === activeSimIndex;
                    return (
                      <div
                        key={sim.id || index}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all ${isActive
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 bg-slate-100'
                          }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectSimTab(index)}
                          className="flex items-center gap-1.5 cursor-pointer focus:outline-none"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>{sim.name}</span>
                          {isActive && (
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveSimulationFromWorkspace(index);
                          }}
                          className="p-0.5 text-slate-400 hover:text-rose-600 rounded transition-all cursor-pointer"
                          title="Save & Remove Tab"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsAddSimModalOpen(true)}
                disabled={saving}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-all cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" /> Add Simulation
              </button>

              <button
                type="button"
                onClick={handleClearAllSimulations}
                disabled={saving || simulations.length === 0}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-all cursor-pointer disabled:opacity-40 shadow-2xs"
                title="Clear all simulations"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear All Simulations
              </button>

              {simulations.length > 0 && (
                <button
                  type="button"
                  onClick={handleDuplicateSimulation}
                  disabled={saving}
                  className="p-1.5 rounded-lg text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 transition-all cursor-pointer disabled:opacity-40 shadow-2xs"
                  title="Duplicate Current Simulation"
                >
                  <Copy className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Empty State Banner if no active simulations */}
          {simulations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-xs space-y-4 my-4">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Sliders className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">No Active Simulations</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Click "+ Add Simulation" to select a destination country and operator, or choose an operator from the directory to start simulating.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddSimModalOpen(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-xs inline-flex items-center gap-2 cursor-pointer transition-all"
              >
                <Plus className="w-4 h-4" />
                Add Simulation
              </button>
            </div>
          ) : (
            /* Main Even 50/50 Split Workspace with Clean Vertical Divider */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-2 items-start">

              {/* LEFT PANEL: Carrier Inputs & Baseline Parameters (Even 50% Width) */}
              <div className="space-y-6 pr-0 lg:pr-2">

                {/* Active Simulation Header & Baseline Controls */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    {isEditingName ? (
                      <div className="flex items-center gap-2 w-full max-w-md">
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          className="px-3 py-1.5 text-sm font-bold border border-blue-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 w-full"
                          placeholder="Simulation Name"
                        />
                        <button
                          onClick={() => {
                            setIsEditingName(false);
                            triggerLocalRecalculate(draftOutgoingMins, draftIncomingMins, draftOutgoingRevRate, draftCarriers);
                          }}
                          className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                        >
                          <Save className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-bold text-slate-900">{draftName}</h3>
                        <button
                          onClick={() => setIsEditingName(true)}
                          className="p-1 text-slate-400 hover:text-blue-600 rounded transition-all"
                          title="Rename Simulation"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <span className="text-xs font-medium text-slate-500">
                      Independent Scenario
                    </span>
                  </div>

                  {/* Baseline Traffic & Price Parameters */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                        Total Outgoing Mins
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="5000"
                        value={draftOutgoingMins}
                        onChange={(e) => handleTrafficParamChange('outgoingMinutes', Number(e.target.value))}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-blue-700 focus:ring-2 focus:ring-blue-500 focus:outline-none shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                        Total Incoming Mins
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="5000"
                        value={draftIncomingMins}
                        onChange={(e) => handleTrafficParamChange('incomingMinutes', Number(e.target.value))}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-teal-700 focus:ring-2 focus:ring-teal-500 focus:outline-none shadow-2xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1.5">
                        Outgoing Rev / Min
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.05"
                          value={draftOutgoingRevRate}
                          onChange={(e) => handleTrafficParamChange('outgoingRevenueRate', Number(e.target.value))}
                          className="w-full pl-7 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-900 focus:ring-2 focus:ring-slate-500 focus:outline-none shadow-2xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Dynamic Carrier Shares & Rates Section - Clean Table Layout */}
                <div className="space-y-4 pt-4 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-blue-600" />
                      <h3 className="text-sm font-bold text-slate-900">Operator Shares & Commercial Rates</h3>
                    </div>

                    <button
                      onClick={handleAddCarrier}
                      className="flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 border border-blue-200 rounded-lg transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Operator
                    </button>
                  </div>

                  {/* Shares Totals Status */}
                  <div className="flex flex-wrap items-center gap-6 text-xs py-2 px-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-500">Outgoing Share Total:</span>
                      <span className={`inline-flex items-center gap-1 font-bold ${isOut100 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {outShareSum.toFixed(1)}% {isOut100 ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-500">Incoming Share Total:</span>
                      <span className={`inline-flex items-center gap-1 font-bold ${isInc100 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {incShareSum.toFixed(1)}% {isInc100 ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                      </span>
                    </div>
                  </div>

                  {/* Sleek Carrier Input Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                          <th className="py-2 pr-3">Operator Name</th>
                          <th className="py-2 px-2 text-center w-24">Out Share %</th>
                          <th className="py-2 px-2 text-center w-24">Inc Share %</th>
                          <th className="py-2 px-2 text-center w-28">Inc Rev ($/m)</th>
                          <th className="py-2 px-2 text-center w-28">Out Cost ($/m)</th>
                          <th className="py-2 pl-2 text-right w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draftCarriers.map((carrier, idx) => (
                          <tr key={carrier.id || idx} className="hover:bg-slate-50/60 transition-all">
                            <td className="py-2.5 pr-3">
                              <input
                                type="text"
                                value={carrier.carrierName}
                                onChange={(e) => handleCarrierChange(idx, 'carrierName', e.target.value)}
                                placeholder="Operator Name"
                                className="px-2.5 py-1 text-xs font-bold text-slate-900 bg-white border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none w-full"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                value={carrier.outgoingShare}
                                onChange={(e) => handleCarrierChange(idx, 'outgoingShare', Number(e.target.value))}
                                className="w-full text-center px-2 py-1 bg-white border border-slate-200 rounded-md font-bold text-blue-700 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                value={carrier.incomingShare}
                                onChange={(e) => handleCarrierChange(idx, 'incomingShare', Number(e.target.value))}
                                className="w-full text-center px-2 py-1 bg-white border border-slate-200 rounded-md font-bold text-teal-700 focus:ring-2 focus:ring-teal-500 focus:outline-none"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min="0"
                                step="0.05"
                                value={carrier.incomingRevenueRate}
                                onChange={(e) => handleCarrierChange(idx, 'incomingRevenueRate', Number(e.target.value))}
                                className="w-full text-center px-2 py-1 bg-white border border-slate-200 rounded-md font-bold text-slate-800 focus:ring-2 focus:ring-slate-500 focus:outline-none"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                min="0"
                                step="0.05"
                                value={carrier.outgoingCostRate}
                                onChange={(e) => handleCarrierChange(idx, 'outgoingCostRate', Number(e.target.value))}
                                className="w-full text-center px-2 py-1 bg-white border border-slate-200 rounded-md font-bold text-rose-700 focus:ring-2 focus:ring-rose-500 focus:outline-none"
                              />
                            </td>
                            <td className="py-2.5 pl-2 text-right">
                              {draftCarriers.length > 1 && (
                                <button
                                  onClick={() => handleRemoveCarrier(idx)}
                                  className="p-1 text-slate-400 hover:text-rose-600 transition-all"
                                  title="Remove Carrier"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* RIGHT PANEL: Simulated Results Workspace (Even 50% Width with Vertical Split Line) */}
              <div className="space-y-6 pl-0 lg:pl-8 lg:border-l lg:border-slate-200">

                {/* Simulation Overall KPI Summary Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-indigo-600" />
                      <h3 className="text-sm font-bold text-slate-900">Simulation Summary Results</h3>
                    </div>
                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                      Real-Time
                    </span>
                  </div>

                  {activeSim && activeSim.totals ? (
                    <div className="space-y-5">
                      {/* Net Commercial Profit Metric */}
                      <div className="p-4 rounded-xl border border-slate-200 bg-white shadow-2xs flex items-center justify-between">
                        <div>
                          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-0.5">
                            Net Commercial Profit
                          </span>
                          <span className={`text-2xl font-extrabold ${activeSim.totals.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            ${activeSim.totals.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        <span className={`inline-flex items-center text-xs font-bold px-2.5 py-1 rounded-full ${activeSim.totals.netProfit >= 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}>
                          {activeSim.totals.netProfit >= 0 ? <ArrowUpRight className="w-3.5 h-3.5 mr-0.5" /> : <ArrowDownRight className="w-3.5 h-3.5 mr-0.5" />}
                          {activeSim.totals.profitMarginPct.toFixed(2)}% Margin
                        </span>
                      </div>

                      {/* Clean 2-Column Financial Breakdown Grid */}
                      <div className="grid grid-cols-2 gap-y-4 gap-x-6 py-2">
                        <div>
                          <span className="text-[11px] font-medium text-slate-500 block">Total Revenue</span>
                          <span className="text-base font-bold text-blue-700">
                            ${activeSim.totals.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div>
                          <span className="text-[11px] font-medium text-slate-500 block">Total Wholesale Cost</span>
                          <span className="text-base font-bold text-rose-600">
                            ${activeSim.totals.totalWholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100">
                          <span className="text-[11px] font-medium text-slate-500 block">Incoming Revenue</span>
                          <span className="text-sm font-semibold text-slate-800">
                            ${activeSim.totals.totalIncomingRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100">
                          <span className="text-[11px] font-medium text-slate-500 block">Subscriber Revenue</span>
                          <span className="text-sm font-semibold text-slate-800">
                            ${activeSim.totals.totalSubscriberRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100">
                          <span className="text-[11px] font-medium text-slate-500 block">Total Incoming Mins</span>
                          <span className="text-sm font-semibold text-teal-700">
                            {activeSim.totals.totalIncomingTraffic.toLocaleString('en-US')} mins
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100">
                          <span className="text-[11px] font-medium text-slate-500 block">Total Outgoing Mins</span>
                          <span className="text-sm font-semibold text-blue-700">
                            {activeSim.totals.totalOutgoingTraffic.toLocaleString('en-US')} mins
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 py-8 text-center">No calculated results</div>
                  )}
                </div>

                {/* Carrier Level Breakdown Table */}
                <div className="space-y-3 pt-4 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-purple-600" />
                      <h3 className="text-sm font-bold text-slate-900">Operator Breakdown</h3>
                    </div>
                    <span className="text-xs text-slate-400 font-medium">
                      {activeSim?.carrierResults?.length || 0} Carriers
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                          <th className="py-2">Carrier</th>
                          <th className="py-2 text-right">Out Mins</th>
                          <th className="py-2 text-right">Inc Mins</th>
                          <th className="py-2 text-right">Revenue</th>
                          <th className="py-2 text-right">Cost</th>
                          <th className="py-2 text-right">Profit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                        {activeSim?.carrierResults?.map((cr, idx) => (
                          <tr key={cr.id || idx} className="hover:bg-slate-50/60 transition-all">
                            <td className="py-2 font-bold text-slate-900">
                              {cr.carrierName}
                              <div className="text-[10px] text-slate-400 font-normal">
                                Out {cr.outgoingSharePct}% | Inc {cr.incomingSharePct}%
                              </div>
                            </td>
                            <td className="py-2 text-right font-bold text-blue-700">
                              {cr.calculatedOutgoingTraffic.toLocaleString('en-US')}
                            </td>
                            <td className="py-2 text-right font-bold text-teal-700">
                              {cr.calculatedIncomingTraffic.toLocaleString('en-US')}
                            </td>
                            <td className="py-2 text-right font-bold text-slate-900">
                              ${cr.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-2 text-right font-bold text-rose-600">
                              ${cr.wholesaleCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                            <td className={`py-2 text-right font-bold ${cr.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              ${cr.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>
            </div>
          )
          }
        </>
      )}

      {/* MODE 2: Side-by-Side Simulation Comparison Matrix */}
      {workspaceMode === 'comparison' && (
        <SimulationComparisonMatrix
          simulations={simulations}
          onSelectSimulationToCopy={(simId) => handleCopySimulationToFinalScenario(simId)}
        />
      )}

      {/* MODE 3: Final Scenario Consolidated Decision Workspace */}
      {workspaceMode === 'final' && (
        <FinalScenarioWorkspace
          simulations={simulations}
          onFinalScenarioUpdated={fetchSimulations}
          onProceedToApproval={(scen) => {
            setActiveFinalScenario(scen);
            setWorkspaceMode('decision');
          }}
        />
      )}

      {/* MODE 4: Final Decision & Formal Business Approval Page */}
      {workspaceMode === 'decision' && (
        <FinalDecisionApprovalPage
          finalScenario={activeFinalScenario}
          onBackToFinalScenario={() => setWorkspaceMode('final')}
          onApprovalSuccess={fetchSimulations}
          onRedirectToHistory={() => setWorkspaceMode('history')}
        />
      )}

      {/* MODE 5: Approval History Repository */}
      {workspaceMode === 'history' && (
        <ApprovalHistoryWorkspace />
      )}

      {/* MODE: Commercial Scenario Visualizations */}
      {workspaceMode === 'visualizations' && (
        <SimulationVisualizations
          simulations={simulations}
          finalScenario={activeFinalScenario}
        />
      )}



      {/* Add Simulation Pop-Up Modal (Country & Operator Selection) */}
      {isAddSimModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full p-6 space-y-6 animate-in fade-in zoom-in duration-150">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">Add New Operator Simulation</h3>
                  <p className="text-xs text-slate-500">Select destination country & operator to create a new simulation scenario</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddSimModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Step 1: Country Selection */}
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-blue-600" />
                Choose Destination Country
              </label>

              <div className="relative" ref={modalDropdownRef}>
                <button
                  type="button"
                  onClick={() => setModalCountryDropdownOpen(!modalCountryDropdownOpen)}
                  className="w-full bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-4 py-2.5 text-left text-sm font-bold text-slate-900 flex items-center justify-between cursor-pointer focus:ring-2 focus:ring-blue-500"
                >
                  <span>{modalSelectedCountry ? modalSelectedCountry.country : 'Select Country...'}</span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${modalCountryDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {modalCountryDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-lg z-50 p-2 space-y-2 max-h-56 flex flex-col">
                    <div className="relative sticky top-0 bg-white">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                      <input
                        type="text"
                        value={modalCountrySearch}
                        onChange={(e) => setModalCountrySearch(e.target.value)}
                        placeholder="Search country..."
                        autoFocus
                        className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div className="overflow-y-auto flex-1 divide-y divide-slate-50 pr-1">
                      {mnoCountries
                        .filter((c: any) => c.country.toLowerCase().includes(modalCountrySearch.toLowerCase()))
                        .map((c: any) => {
                          const isSel = modalSelectedCountry?.country === c.country;
                          return (
                            <button
                              key={c.country}
                              type="button"
                              onClick={() => {
                                setModalSelectedCountry(c);
                                setModalCountryDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${isSel ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                              <span>{c.country}</span>
                              {isSel && <Check className="w-3.5 h-3.5 text-blue-600" />}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Step 2: Operators Grid for Selected Country */}
            {modalSelectedCountry && (
              <div className="space-y-3 pt-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-blue-600" />
                  Choose Operator in {modalSelectedCountry.country}
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-1">
                  {modalSelectedCountry.operators.map((op: any, idx: number) => (
                    <div
                      key={idx}
                      className="p-3.5 bg-slate-50 border border-slate-200 hover:border-blue-400 rounded-xl flex items-center justify-between gap-3 group transition-all"
                    >
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Destination Operator</span>
                        <span className="text-xs font-extrabold text-slate-900 group-hover:text-blue-600 transition-colors">{op.operatorName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCreateSimulationFromModal(modalSelectedCountry.country, op.operatorName)}
                        disabled={saving}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition-all cursor-pointer shadow-2xs shrink-0"
                      >
                        Go to Simulation
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Pop-up Modal for Clear All Simulations */}
      {isConfirmClearAllOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center font-bold shrink-0">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Clear All Simulations</h3>
                <p className="text-xs text-slate-500">Confirmation Required</p>
              </div>
            </div>

            <p className="text-sm font-semibold text-slate-700">
              Are you sure you want to clear all the simulations?
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirmClearAllOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmClearAllSimulations}
                className="px-4.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Pop-up Modal for Reset Baseline */}
      {isConfirmResetOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center font-bold shrink-0">
                <RotateCcw className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Reset Baseline</h3>
                <p className="text-xs text-slate-500">Confirmation Required</p>
              </div>
            </div>

            <p className="text-sm font-semibold text-slate-700">
              Are you sure you want to reset the simulation to baseline values?
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsConfirmResetOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmResetToBaseline}
                className="px-4.5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition-all cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CarrierSimulationWorkspace;
