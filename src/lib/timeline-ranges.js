import { formatHM } from "./board-rules.js";

/** Intervalos em minutos locais. O fim de um pode ser o início do próximo. */
export function timelineRangeError({ start, end }, workday, occupied) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < workday.start || end > workday.end)
    return "Marque os dois pontos dentro da jornada.";
  if (end <= start) return "Marque o fim depois do início.";
  const conflict = occupied.find(slot => start < slot.end && end > slot.start);
  if (conflict) return `O horário se sobrepõe a ${conflict.key} (${formatHM(conflict.start)}–${formatHM(conflict.end)}).`;
  return "";
}
