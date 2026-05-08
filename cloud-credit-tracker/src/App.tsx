/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Play, 
  Pause, 
  Square, 
  RotateCcw, 
  RefreshCw, 
  ChevronDown, 
  ChevronUp, 
  Download, 
  Trash2,
  AlertTriangle,
  Zap,
  Activity,
  ArrowRightLeft,
  LayoutGrid
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ProviderStatus, type ProviderState, type SessionLogEntry } from './types';

// Constants
const TICK_RATE = 1000;
const SECONDS_IN_HOUR = 3600;
const MAX_TOTAL_BUDGET = 200;

const STORAGE_KEY = 'npSovereign_tracker';

export default function App() {
  // --- STATE INITIALIZATION WITH PERSISTENCE ---
  const [providers, setProviders] = useState<ProviderState[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.providers) return parsed.providers;
      } catch (e) {
        console.error("Failed to parse saved state", e);
      }
    }
    return [
      {
        id: 'p1',
        name: 'IBM Cloud',
        instanceARate: 1.20,
        instanceBRate: 0.85,
        totalCredit: 50.00,
        remainingCredit: 50.00,
        status: ProviderStatus.IDLE,
        sessionStartTime: null,
        sessionElapsedTime: 0,
        logs: []
      },
      {
        id: 'p2',
        name: 'OVH Cloud US',
        instanceARate: 0.95,
        instanceBRate: 0.72,
        totalCredit: 30.00,
        remainingCredit: 30.00,
        status: ProviderStatus.IDLE,
        sessionStartTime: null,
        sessionElapsedTime: 0,
        logs: []
      }
    ];
  });

  const [isParallelMode, setIsParallelMode] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved).isParallelMode || false;
      } catch (e) {}
    }
    return false;
  });

  const [globalElapsedTime, setGlobalElapsedTime] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved).globalElapsedTime || 0;
      } catch (e) {}
    }
    return 0;
  });
  
  const [isGlobalTimerStarted, setIsGlobalTimerStarted] = useState(false);
  const [showFullDepletedAlert, setShowFullDepletedAlert] = useState(false);

  // --- PERSISTENCE EFFECT ---
  useEffect(() => {
    const stateToSave = {
      providers,
      isParallelMode,
      globalElapsedTime,
      lastUpdated: Date.now()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
  }, [providers, isParallelMode, globalElapsedTime]);

  // --- AUTO-REFRESH SYNC (as requested: every 5s if active) ---
  useEffect(() => {
    const anyRunning = providers.some(p => p.status === ProviderStatus.RUNNING);
    if (!anyRunning) return;

    const interval = setInterval(() => {
      // Just a safety sync to localStorage in case of crashes
      const stateToSave = {
        providers,
        isParallelMode,
        globalElapsedTime,
        lastUpdated: Date.now()
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
    }, 5000);

    return () => clearInterval(interval);
  }, [providers, isParallelMode, globalElapsedTime]);

  // --- REFS FOR TIMER ---
  const providersRef = useRef(providers);
  providersRef.current = providers;

  const isParallelModeRef = useRef(isParallelMode);
  isParallelModeRef.current = isParallelMode;

  // --- HELPERS ---
  const formatTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const getCombinedRate = (provider: ProviderState) => {
    return provider.instanceARate + provider.instanceBRate;
  };

  const getRatePerSecond = (provider: ProviderState) => {
    return getCombinedRate(provider) / SECONDS_IN_HOUR;
  };

  const getTimeRemaining = (provider: ProviderState) => {
    const rate = getCombinedRate(provider);
    if (rate <= 0) return 0;
    return (provider.remainingCredit / rate) * SECONDS_IN_HOUR;
  };

  // --- ACTIONS ---
  const updateProvider = (id: string, updates: Partial<ProviderState>) => {
    setProviders(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const handleStart = (id: string) => {
    const provider = providers.find(p => p.id === id);
    if (!provider) return;

    if (getCombinedRate(provider) <= 0) return;
    if (provider.remainingCredit <= 0) return;

    updateProvider(id, {
      status: ProviderStatus.RUNNING,
      sessionStartTime: provider.sessionStartTime || Date.now()
    });

    if (!isGlobalTimerStarted) setIsGlobalTimerStarted(true);
  };

  const handlePause = (id: string) => {
    updateProvider(id, { status: ProviderStatus.PAUSED });
  };

  const handleStop = (id: string) => {
    const provider = providers.find(p => p.id === id);
    if (!provider) return;

    if (provider.status === ProviderStatus.IDLE) return;

    const newLog: SessionLogEntry = {
      timestamp: new Date().toLocaleTimeString(),
      duration: formatTime(provider.sessionElapsedTime),
      cost: provider.totalCredit - provider.remainingCredit - (provider.logs.reduce((sum, l) => sum + l.cost, 0)),
      remaining: provider.remainingCredit
    };

    // Calculate actual session cost more purely:
    // It's better to just track how much was consumed since last log.
    // But the prompt says "consumed amount". Let's use the difference.
    
    updateProvider(id, {
      status: ProviderStatus.IDLE,
      logs: [newLog, ...provider.logs].slice(0, 10),
      sessionElapsedTime: 0,
      sessionStartTime: null
    });
  };

  const handleResetSession = (id: string) => {
    updateProvider(id, {
      sessionElapsedTime: 0,
      status: ProviderStatus.IDLE,
      sessionStartTime: null
    });
  };

  const handleRestoreCredit = (id: string) => {
    const provider = providers.find(p => p.id === id);
    if (!provider) return;
    updateProvider(id, {
      remainingCredit: provider.totalCredit,
      status: provider.totalCredit > 0 ? ProviderStatus.IDLE : ProviderStatus.DEPLETED
    });
  };

  const handleDeleteLog = (providerId: string, logIndex: number) => {
    setProviders(prev => prev.map(p => {
      if (p.id === providerId) {
        return {
          ...p,
          logs: p.logs.filter((_, i) => i !== logIndex)
        };
      }
      return p;
    }));
  };

  const [notification, setNotification] = useState<string | null>(null);

  // --- TIMER LOGIC ---
  useEffect(() => {
    const interval = setInterval(() => {
      const currentProviders = providersRef.current;
      const parallel = isParallelModeRef.current;

      let anyRunning = false;
      
      setProviders(prev => {
        let p1Depleted = prev[0].remainingCredit <= 0;
        let p2Depleted = prev[1].remainingCredit <= 0;

        const next = prev.map((p, idx) => {
          const isP1 = idx === 0;
          const isP2 = idx === 1;

          let shouldBurn = false;

          if (p.status === ProviderStatus.RUNNING) {
            if (parallel) {
              shouldBurn = true;
            } else {
              if (isP1) {
                shouldBurn = true;
              } else if (isP2 && p1Depleted) {
                shouldBurn = true;
              } else {
                p.status = ProviderStatus.PAUSED;
              }
            }
          }

          if (shouldBurn) {
            anyRunning = true;
            const ratePerSec = (p.instanceARate + p.instanceBRate) / SECONDS_IN_HOUR;
            let nextRemaining = p.remainingCredit - ratePerSec;
            let nextStatus = p.status;

            if (nextRemaining <= 0) {
              nextRemaining = 0;
              nextStatus = ProviderStatus.DEPLETED;
            }

            return {
              ...p,
              remainingCredit: nextRemaining,
              status: nextStatus,
              sessionElapsedTime: p.sessionElapsedTime + 1
            };
          }

          return p;
        });

        // Handoff logic: If P1 just became depleted and we are in sequential mode
        if (!parallel && prev[0].remainingCredit > 0 && next[0].remainingCredit <= 0) {
          if (next[1].remainingCredit > 0 && next[1].status !== ProviderStatus.RUNNING) {
            next[1].status = ProviderStatus.RUNNING;
            next[1].sessionStartTime = Date.now();
            setNotification("IBM Cloud credit exhausted — OVH Cloud US is now active");
            setTimeout(() => setNotification(null), 5000);
          }
        }

        return next;
      });

      if (anyRunning) {
        setGlobalElapsedTime(prev => prev + 1);
      }

      if (currentProviders.every(p => p.remainingCredit <= 0)) {
        setShowFullDepletedAlert(true);
      }
    }, TICK_RATE);

    return () => clearInterval(interval);
  }, []);

  // --- KEYBOARD SHORTCUTS ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;

      if (e.code === 'Space') {
        e.preventDefault();
        // Toggle play/pause for active provider
        const currentProviders = providersRef.current;
        const parallel = isParallelModeRef.current;

        if (parallel) {
           // In parallel, which one to toggle? Let's say all running -> pause all, else play first idle
           const running = currentProviders.filter(p => p.status === ProviderStatus.RUNNING);
           if (running.length > 0) {
             running.forEach(p => handlePause(p.id));
           } else {
             const available = currentProviders.find(p => p.remainingCredit > 0);
             if (available) handleStart(available.id);
           }
        } else {
          const p1 = currentProviders[0];
          const p2 = currentProviders[1];
          const active = p1.remainingCredit > 0 ? p1 : p2;
          if (active.status === ProviderStatus.RUNNING) {
            handlePause(active.id);
          } else if (active.remainingCredit > 0) {
            handleStart(active.id);
          }
        }
      }

      if (e.code === 'KeyR') {
        const currentProviders = providersRef.current;
        const p1 = currentProviders[0];
        const p2 = currentProviders[1];
        const active = p1.remainingCredit > 0 ? p1 : p2;
        handleResetSession(active.id);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleStart, handlePause, handleResetSession]);

  // --- RENDER HELPERS ---
  const totalBudget = providers.reduce((sum, p) => sum + p.totalCredit, 0);
  const totalRemaining = providers.reduce((sum, p) => sum + p.remainingCredit, 0);
  const totalConsumed = totalBudget - totalRemaining;
  
  const activeProvider = isParallelMode 
    ? providers.filter(p => p.status === ProviderStatus.RUNNING)
    : providers.find(p => p.status === ProviderStatus.RUNNING) || 
      (providers[0].remainingCredit > 0 ? providers[0] : providers[1]);

  const currentActiveRate = isParallelMode
    ? providers.filter(p => p.status === ProviderStatus.RUNNING).reduce((sum, p) => sum + getCombinedRate(p), 0)
    : (providers.find(p => p.status === ProviderStatus.RUNNING) ? getCombinedRate(providers.find(p => p.status === ProviderStatus.RUNNING)!) : 0);

  const globalTimeRemaining = currentActiveRate > 0 ? (totalRemaining / currentActiveRate) * SECONDS_IN_HOUR : 0;

  return (
    <div className="min-h-screen bg-dark-bg font-sans p-4 md:p-8 space-y-6 flex flex-col items-center">
      
      {/* GLOBAL SUMMARY BAR */}
      <header className="sticky top-0 z-50 w-full max-w-7xl glass-panel p-4 grid grid-cols-2 md:grid-cols-6 gap-4">
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Total Budget</span>
          <span className="font-mono text-lg font-bold tabular-nums text-white">${totalBudget.toFixed(2)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Total Consumed</span>
          <span className="font-mono text-lg font-bold tabular-nums text-brand-red">${totalConsumed.toFixed(2)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Total Remaining</span>
          <span className="font-mono text-lg font-bold tabular-nums text-brand-green">${totalRemaining.toFixed(2)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Global Elapsed</span>
          <span className="font-mono text-lg font-bold tabular-nums text-brand-blue">{formatTime(globalElapsedTime)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Est. Time Remaining</span>
          <span className="font-mono text-lg font-bold tabular-nums text-brand-amber">{formatTime(globalTimeRemaining)}</span>
        </div>
        <div className="flex items-center justify-end space-x-3">
          <div className="flex flex-col items-end">
            <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Parallel Mode</span>
            <button 
              onClick={() => setIsParallelMode(prev => !prev)}
              aria-label="Toggle Parallel Mode"
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand-blue focus:ring-offset-2 focus:ring-offset-dark-bg ${isParallelMode ? 'bg-brand-blue' : 'bg-gray-700'}`}
            >
              <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${isParallelMode ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
          <div className="h-full w-[1px] bg-brand-silver/20 hidden md:block" />
          <div className="flex flex-col items-end">
            <span className="text-[10px] uppercase tracking-wider text-brand-silver font-bold">Active</span>
            <div className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              providers.some(p => p.status === ProviderStatus.RUNNING) ? 'bg-brand-green/20 text-brand-green border border-brand-green/30' : 'bg-gray-800 text-brand-silver border border-brand-silver/30'
            }`}>
              {isParallelMode ? 
                (providers.filter(p => p.status === ProviderStatus.RUNNING).length > 0 ? 'MULTIPLE' : 'NONE') :
                (providers.find(p => p.status === ProviderStatus.RUNNING)?.name || 'NONE')
              }
            </div>
          </div>
        </div>
      </header>

      {/* NOTIFICATION BANNER */}
      <AnimatePresence>
        {notification && (
          <motion.div 
            initial={{ y: -100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -100, opacity: 0 }}
            className="fixed top-24 z-[60] glass-panel px-6 py-3 border-brand-amber text-brand-amber font-bold text-sm flex items-center shadow-2xl"
          >
            <AlertTriangle className="w-5 h-5 mr-3" />
            {notification}
          </motion.div>
        )}
      </AnimatePresence>

      {/* PROVIDER PANELS CONTAINER */}
      <main className="w-full max-w-7xl grid grid-cols-1 md:grid-cols-2 gap-8">
        {providers.map((provider, index) => {
          const isLocked = !isParallelMode && index === 1 && providers[0].remainingCredit > 0;
          const combinedRate = getCombinedRate(provider);
          const ratePerSec = getRatePerSecond(provider);
          const timeRemaining = getTimeRemaining(provider);
          const progressPercentage = (provider.remainingCredit / provider.totalCredit) * 100;
          
          let progressColor = 'bg-brand-green';
          if (progressPercentage <= 20) progressColor = 'bg-brand-red';
          else if (progressPercentage <= 50) progressColor = 'bg-brand-amber';

          return (
            <section 
              key={provider.id}
              className={`flex flex-col space-y-4 transition-all duration-500 ${isLocked ? 'opacity-40 grayscale pointer-events-none' : 'opacity-100'}`}
            >
              <div className="glass-panel p-6 space-y-6 relative overflow-hidden">
                {/* Background active glow */}
                <AnimatePresence>
                  {provider.status === ProviderStatus.RUNNING && (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 0.05 }}
                      exit={{ opacity: 0 }}
                      className="absolute inset-0 bg-brand-green pointer-events-none"
                    />
                  )}
                </AnimatePresence>

                {/* HEADER */}
                <div className="flex justify-between items-center border-b border-brand-silver/10 pb-4">
                  <input 
                    type="text" 
                    value={provider.name}
                    onChange={(e) => updateProvider(provider.id, { name: e.target.value })}
                    className="bg-transparent border-none p-0 text-xl font-bold tracking-tight text-white focus:ring-0 w-1/2"
                  />
                  <div className={`flex items-center space-x-2 px-3 py-1 rounded-full text-[10px] font-black tracking-widest border ${
                    provider.status === ProviderStatus.RUNNING ? 'bg-brand-green/10 text-brand-green border-brand-green/30 px-4' :
                    provider.status === ProviderStatus.PAUSED ? 'bg-brand-amber/10 text-brand-amber border-brand-amber/30' :
                    provider.status === ProviderStatus.DEPLETED ? 'bg-brand-red/10 text-brand-red border-brand-red/30' :
                    'bg-brand-silver/10 text-brand-silver border-brand-silver/30'
                  }`}>
                    {provider.status === ProviderStatus.RUNNING && <Activity className="w-3 h-3 animate-pulse" />}
                    <span>{provider.status}</span>
                  </div>
                </div>

                {/* RATE CONFIGURATOR */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-brand-silver">Instance GPU $/hr</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-silver-light font-mono text-sm">$</span>
                      <input 
                        type="number"
                        step="0.000001"
                        value={provider.instanceARate}
                        onChange={(e) => updateProvider(provider.id, { instanceARate: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-black/40 border border-brand-silver/20 rounded-md py-2 pl-7 pr-3 font-mono text-sm focus:border-brand-blue outline-none transition-colors"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-brand-silver">Instance CPU $/hr</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-silver-light font-mono text-sm">$</span>
                      <input 
                        type="number"
                        step="0.000001"
                        value={provider.instanceBRate}
                        onChange={(e) => updateProvider(provider.id, { instanceBRate: parseFloat(e.target.value) || 0 })}
                        className="w-full bg-black/40 border border-brand-silver/20 rounded-md py-2 pl-7 pr-3 font-mono text-sm focus:border-brand-blue outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* COMBINED RATE DISPLAY */}
                <div className="p-4 bg-black/20 rounded-lg metallic-border flex justify-between items-center">
                  <div>
                    <div className="text-[9px] uppercase font-bold text-brand-silver tracking-widest">Combined Rate</div>
                    <div className="font-mono text-lg text-brand-blue tabular-nums">${combinedRate.toFixed(2)}<span className="text-xs text-brand-silver">/hr</span></div>
                  </div>
                </div>

                {/* SESSION TIMER & CREDIT POOL */}
                <div className="space-y-4">
                  <div className="p-3 bg-brand-blue/5 border border-brand-blue/20 rounded-lg flex justify-between items-center transition-colors">
                    <div>
                      <div className="text-[9px] uppercase font-bold text-brand-blue tracking-widest">Current Session Duration</div>
                      <div className="font-mono text-xl text-white tabular-nums">{formatTime(provider.sessionElapsedTime)}</div>
                    </div>
                    <div className="w-10 h-10 rounded-full bg-brand-blue/10 flex items-center justify-center">
                      <Activity className={`w-5 h-5 text-brand-blue ${provider.status === ProviderStatus.RUNNING ? 'animate-pulse' : ''}`} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase font-bold text-brand-silver">Total Credit Pool (Max: $200)</label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-silver-light font-mono text-sm">$</span>
                        <input 
                          type="number"
                          value={provider.totalCredit}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            const otherProviderId = providers.find(p => p.id !== provider.id)?.id;
                            
                            // Target global max is 200.
                            // If user writes 200, we must ensure other provider is 0 to keep global sum at exactly 200.
                            let cappedVal = Math.min(val, MAX_TOTAL_BUDGET);
                            
                            setProviders(prev => {
                              const other = prev.find(p => p.id !== provider.id);
                              let otherBudget = other ? other.totalCredit : 0;
                              
                              // If current + other > 200, we force other to decrease
                              if (cappedVal + otherBudget > MAX_TOTAL_BUDGET) {
                                otherBudget = Math.max(0, MAX_TOTAL_BUDGET - cappedVal);
                              }

                              return prev.map(p => {
                                if (p.id === provider.id) {
                                  return { ...p, totalCredit: cappedVal, remainingCredit: cappedVal };
                                }
                                if (p.id === otherProviderId) {
                                  return { ...p, totalCredit: otherBudget, remainingCredit: otherBudget };
                                }
                                return p;
                              });
                            });
                          }}
                          max={200}
                          className="w-full bg-black/40 border border-brand-silver/20 rounded-md py-2 pl-7 pr-3 font-mono text-sm focus:border-brand-blue outline-none transition-colors"
                        />
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <label className="text-[10px] uppercase font-bold text-brand-silver">Remaining Credit</label>
                      <motion.div 
                        key={provider.remainingCredit}
                        initial={{ scale: 1.05 }}
                        animate={{ scale: 1 }}
                        className="font-mono text-2xl font-black text-white tabular-nums"
                      >
                        ${provider.remainingCredit.toFixed(2)}
                      </motion.div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-[10px] font-bold text-brand-silver uppercase tracking-widest">
                      <span>Time Remaining</span>
                      <span className="font-mono text-brand-amber">{formatTime(timeRemaining)}</span>
                    </div>
                    <div className="h-2 w-full bg-gray-800 rounded-full overflow-hidden">
                      <motion.div 
                        className={`h-full ${progressColor}`}
                        initial={{ width: 0 }}
                        animate={{ width: `${progressPercentage}%` }}
                        transition={{ duration: 0.5 }}
                      />
                    </div>
                  </div>
                </div>

                {/* CONTROLS */}
                <div className="grid grid-cols-4 gap-2">
                  <button 
                    onClick={() => handleStart(provider.id)}
                    aria-label={`Start session for ${provider.name}`}
                    disabled={combinedRate <= 0 || provider.remainingCredit <= 0 || provider.status === ProviderStatus.RUNNING}
                    className="flex flex-col items-center justify-center p-3 rounded-md border border-brand-green/30 bg-brand-green/10 text-brand-green hover:bg-brand-green/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    <span className="text-[8px] font-black uppercase mt-1">Start</span>
                  </button>
                  <button 
                    onClick={() => handlePause(provider.id)}
                    aria-label={`Pause session for ${provider.name}`}
                    disabled={provider.status !== ProviderStatus.RUNNING}
                    className="flex flex-col items-center justify-center p-3 rounded-md border border-brand-amber/30 bg-brand-amber/10 text-brand-amber hover:bg-brand-amber/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    <Pause className="w-5 h-5 fill-current" />
                    <span className="text-[8px] font-black uppercase mt-1">Pause</span>
                  </button>
                  <button 
                    onClick={() => handleStop(provider.id)}
                    aria-label={`Stop session for ${provider.name}`}
                    disabled={provider.status === ProviderStatus.IDLE || provider.status === ProviderStatus.DEPLETED}
                    className="flex flex-col items-center justify-center p-3 rounded-md border border-brand-red/30 bg-brand-red/10 text-brand-red hover:bg-brand-red/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                  >
                    <Square className="w-5 h-5 fill-current" />
                    <span className="text-[8px] font-black uppercase mt-1">Stop</span>
                  </button>
                  <div className="grid grid-rows-2 gap-2">
                    <button 
                      onClick={() => handleResetSession(provider.id)}
                      aria-label={`Reset session for ${provider.name}`}
                      className="flex items-center justify-center rounded-md border border-brand-silver/20 bg-gray-800 text-brand-silver hover:bg-gray-700 transition-all text-[8px] font-black uppercase"
                    >
                      <RotateCcw className="w-3 h-3 mr-1" /> Reset
                    </button>
                    <button 
                      onClick={() => handleRestoreCredit(provider.id)}
                      aria-label={`Restore credit for ${provider.name}`}
                      className="flex items-center justify-center rounded-md border border-brand-silver/20 bg-gray-800 text-brand-silver hover:bg-gray-700 transition-all text-[8px] font-black uppercase"
                    >
                      <RefreshCw className="w-3 h-3 mr-1" /> Restore
                    </button>
                  </div>
                </div>

                {/* LOGS */}
                <details className="group">
                  <summary className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-brand-silver cursor-pointer list-none hover:text-white transition-colors">
                    <div className="flex items-center">
                      <LayoutGrid className="w-3 h-3 mr-2" />
                      Session Log
                    </div>
                    <ChevronDown className="w-3 h-3 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-4 space-y-2 max-h-48 overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-brand-silver/20">
                    {provider.logs.length === 0 ? (
                      <div className="text-[10px] text-brand-silver/40 py-4 text-center italic">No sessions recorded</div>
                    ) : (
                      provider.logs.map((log, i) => (
                        <div key={i} className="text-[9px] font-mono flex items-center bg-black/20 p-2 rounded border border-brand-silver/5 hover:border-brand-silver/20 transition-colors group/log">
                          <div className="grid grid-cols-4 flex-1 gap-2">
                            <span className="text-brand-silver">[{log.timestamp}]</span>
                            <span className="text-brand-blue">DUR: {log.duration}</span>
                            <span className="text-brand-red">-${log.cost.toFixed(2)}</span>
                            <span className="text-brand-green text-right">REM: ${log.remaining.toFixed(2)}</span>
                          </div>
                          <button 
                            onClick={() => handleDeleteLog(provider.id, i)}
                            className="ml-2 p-1 text-brand-silver/40 hover:text-brand-red transition-colors opacity-0 group-hover/log:opacity-100"
                            aria-label="Delete log entry"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))
                    )}
                    {provider.logs.length > 0 && (
                      <button 
                         onClick={() => {
                           const content = provider.logs.map(l => `[${l.timestamp}] DUR: ${l.duration} | COST: $${l.cost.toFixed(2)} | REM: $${l.remaining.toFixed(2)}`).join('\n');
                           const blob = new Blob([content], { type: 'text/plain' });
                           const url = URL.createObjectURL(blob);
                           const a = document.createElement('a');
                           a.href = url;
                           a.download = `${provider.name}_log.txt`;
                           a.click();
                         }}
                         className="w-full mt-2 py-2 flex items-center justify-center text-[8px] font-black uppercase text-brand-silver hover:text-white bg-white/5 rounded transition-all"
                      >
                         <Download className="w-3 h-3 mr-1" /> Export Logs
                      </button>
                    )}
                  </div>
                </details>
              </div>

              {/* WARNINGS */}
              <AnimatePresence>
                {combinedRate === 0 && (
                  <motion.div 
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="flex items-center p-3 bg-brand-amber/10 border border-brand-amber/30 rounded-lg text-brand-amber text-[10px] font-bold"
                  >
                    <AlertTriangle className="w-4 h-4 mr-2 shrink-0" />
                    Set instance rates before starting session.
                  </motion.div>
                )}
                {provider.remainingCredit === 0 && (
                  <motion.div 
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="flex items-center p-3 bg-brand-red/10 border border-brand-red/30 rounded-lg text-brand-red text-[10px] font-bold"
                  >
                    <Zap className="w-4 h-4 mr-2 shrink-0" />
                    Credit pool is empty. Restore credit to continue.
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </main>

      {/* FULL PANEL DEPLETED ALERT */}
      <AnimatePresence>
        {showFullDepletedAlert && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md"
          >
            <motion.div 
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              className="glass-panel max-w-md w-full p-8 text-center space-y-6"
            >
              <div className="flex justify-center">
                <div className="w-16 h-16 rounded-full bg-brand-red/20 flex items-center justify-center">
                  <Zap className="w-8 h-8 text-brand-red" />
                </div>
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-black text-white tracking-tight uppercase">All cloud credits exhausted</h2>
                <p className="text-brand-silver text-sm">Every available provider has been depleted to $0.00.</p>
              </div>
              <div className="bg-black/40 p-4 rounded-lg border border-brand-silver/10 grid grid-cols-2 gap-4">
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-brand-silver uppercase">Total Duration</span>
                  <span className="font-mono text-lg text-white">{formatTime(globalElapsedTime)}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-brand-silver uppercase">Total Cost</span>
                  <span className="font-mono text-lg text-brand-red">${totalConsumed.toFixed(2)}</span>
                </div>
              </div>
              <button 
                onClick={() => setShowFullDepletedAlert(false)}
                className="w-full py-3 bg-brand-blue text-white font-black uppercase tracking-widest text-xs rounded-md shadow-lg shadow-brand-blue/20 hover:brightness-110 active:scale-95 transition-all"
              >
                Return to Dashboard
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="w-full max-w-7xl pt-8 border-t border-brand-silver/5 flex justify-between items-center text-[10px] font-bold text-brand-silver uppercase tracking-widest">
        <div className="flex items-center space-x-4">
          <div className="flex items-center">
             <kbd className="px-2 py-1 bg-gray-800 rounded mr-2 border border-brand-silver/10">SPACE</kbd> Toggle Play/Pause
          </div>
          <div className="flex items-center">
             <kbd className="px-2 py-1 bg-gray-800 rounded mr-2 border border-brand-silver/10">R</kbd> Reset Session
          </div>
        </div>
        <div className="flex items-center space-x-6">
          <button 
            onClick={() => {
              const state = {
                providers,
                isParallelMode,
                globalElapsedTime,
                exportedAt: new Date().toISOString()
              };
              const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `npSovereign_tracker_export_${new Date().toISOString().split('T')[0]}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="flex items-center text-brand-silver/50 hover:text-brand-blue transition-colors"
            title="Export full state as JSON"
          >
            <Download className="w-3 h-3 mr-1" />
            Export JSON
          </button>
          <div className="text-brand-silver/30">
            Enterprise Cloud Monitor v1.0.4
          </div>
        </div>
      </footer>
    </div>
  );
}

