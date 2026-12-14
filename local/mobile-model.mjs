const labels={paused:'Pausiert',ready:'Bereit',running:'Läuft',completed:'Abgeschlossen',stopped:'Gestoppt',pending:'Offen',review:'Prüfung',active:'Aktiv',blocked:'Blockiert',done:'Freigegeben',unknown:'Unbekannt',healthy:'Geprüft',stale:'Veraltet',warning:'Warnung',critical:'Kritisch'};
export const statusLabel=state=>labels[state]??String(state??'Unbekannt');
export function jobActions(role,state){if(role!=='owner')return [];if(state==='paused')return ['start','stop'];if(state==='ready')return ['pause','stop'];return [];}
