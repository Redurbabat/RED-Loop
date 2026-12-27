/** Uhrzeiten und Tage, in der Zeit dieses Rechners. */
export const minutes = text => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };
export const dayName = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** Fällig, wenn Tag und Uhrzeit erreicht sind und heute noch nichts lief. Ein verpasster Termin wird am selben Tag nachgeholt. */
export const due = ({days, time, last}, now) => days.includes(now.getDay()) && now.getHours() * 60 + now.getMinutes() >= minutes(time) && last !== dayName(now);
