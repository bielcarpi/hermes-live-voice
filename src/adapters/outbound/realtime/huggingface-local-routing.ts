import type { LiveToolName } from "../../../application/live-gateway/ports/realtime-model.port.js";
import { SpokenText } from "./spoken-text.js";

const MAX_ROUTED_TEXT_CHARS = 20_000;
const MAX_SPOKEN_TASK_CHARS = 500;
const TASK_ID_PATTERN = /^task_[a-f0-9]{32}$/u;

export interface LocalRoutedAction {
  name: Extract<
    LiveToolName,
    | "continue_hermes_conversation"
    | "start_background_task"
    | "list_background_tasks"
    | "follow_up_background_task"
    | "stop_background_task"
    | "pause_voice_input"
  >;
  args: Record<string, unknown>;
  taskQuestion?: string;
  taskControl?:
    | { type: "stop"; selection: "latest" | "current" | "single" }
    | { type: "stop"; selection: "matching"; query: string }
    | { type: "follow_up"; message: string };
}

export type LocalTaskMatch =
  | { status: "matched"; taskId: string }
  | { status: "ambiguous"; count: number }
  | { status: "not_found" };

export function isExplicitLocalDelegationRequest(text: string): boolean {
  return localRoutedAction(text)?.name === "start_background_task";
}

export function isClearLocalWorkRequest(text: string): boolean {
  const value = boundedText(text);
  if (!value) return false;
  return [
    /^(?:please\s+)?(?:inspect|review|audit|analy[sz]e|research|investigate|check|test|run|execute|build|fix|prepare|search|find|look\s+up|browse|read|open|create|write|edit|update|change|install|remove|delete|deploy|publish|send|download|compare|summari[sz]e)\b/iu,
    /^(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:inspect|review|audit|analy[sz]e|research|investigate|check|test|run|execute|build|fix|prepare|search|find|look\s+up|browse|read|open|create|write|edit|update|change|install|remove|delete|deploy|publish|send|download|compare|summari[sz]e)\b/iu,
    /^(?:i\s+(?:need|want)\s+you\s+to|i(?:'d|\s+would)\s+like\s+you\s+to)\s+(?:inspect|review|audit|analy[sz]e|research|investigate|check|test|run|execute|build|fix|prepare|search|find|look\s+up|browse|read|open|create|write|edit|update|change|install|remove|delete|deploy|publish|send|download|compare|summari[sz]e)\b/iu,
    /^(?:por\s+favor[,.\s]+)?(?:inspecciona|revisa|audita|analiza|investiga|comprueba|prueba|ejecuta|construye|arregla|prepara|busca|lee|abre|crea|escribe|edita|actualiza|cambia|instala|elimina|despliega|publica|env[ií]a|descarga|compara|resume)\b/iu,
    /^(?:puedes|podr[ií]as)\s+(?:por\s+favor\s+)?(?:inspeccionar|revisar|auditar|analizar|investigar|comprobar|probar|ejecutar|construir|arreglar|preparar|buscar|leer|abrir|crear|escribir|editar|actualizar|cambiar|instalar|eliminar|desplegar|publicar|enviar|descargar|comparar|resumir)\b/iu,
    /^(?:si\s+us\s+plau[,.\s]+)?(?:inspecciona|revisa|audita|analitza|investiga|comprova|prova|executa|construeix|arregla|prepara|busca|llegeix|obre|crea|escriu|edita|actualitza|canvia|instal[·l]a|elimina|desplega|publica|envia|descarrega|compara|resumeix)\b/iu,
    /^(?:pots|podries)\s+(?:si\s+us\s+plau\s+)?(?:inspeccionar|revisar|auditar|analitzar|investigar|comprovar|provar|executar|construir|arreglar|preparar|buscar|llegir|obrir|crear|escriure|editar|actualitzar|canviar|instal[·l]ar|eliminar|desplegar|publicar|enviar|descarregar|comparar|resumir)\b/iu,
  ].some((pattern) => pattern.test(value));
}

export function localRoutedAction(text: string): LocalRoutedAction | undefined {
  const value = boundedText(text);
  if (!value) return undefined;
  if ([
    /^(?:please\s+)?delegate\b/iu,
    /^(?:can|could|would|will)\s+you\s+(?:please\s+)?delegate\b/iu,
    /^(?:por\s+favor[,\s]+)?delega\b/iu,
    /^(?:puedes|podr[ií]as|pots|podries)\s+(?:por\s+favor\s+|si\s+us\s+plau\s+)?delegar\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return { name: "start_background_task", args: { message: value } };
  }
  if ([
    /^(?:please\s+)?(?:follow\s+up|continue|keep\s+working)\s+(?:on|from|with)?\s*(?:(?:the|my)\s+)?(?:latest|last|most\s+recent|that)\s+(?:background\s+)?task\b/iu,
    /^(?:please\s+)?(?:use|using|based\s+on|from)\s+(?:(?:the|my)\s+)?(?:latest|last|most\s+recent|that)\s+(?:task|result|output)\b/iu,
    /^(?:please\s+)?(?:use|using)\s+(?:(?:the|my)\s+)?(?:result|output)\s+(?:of|from)\s+(?:(?:the|my)\s+)?(?:latest|last|most\s+recent|that)\s+(?:background\s+)?task\b/iu,
    /^(?:por\s+favor[,.\s]+)?(?:contin[uú]a|sigue\s+trabajando)\s+(?:con|desde|sobre)?\s*(?:la\s+)?(?:[uú]ltima|esa)\s+tarea\b/iu,
    /^(?:por\s+favor[,.\s]+)?(?:usa|usando|bas[aá]ndote\s+en)\s+(?:el\s+)?(?:[uú]ltimo|ese)\s+(?:resultado|output)\b/iu,
    /^(?:si\s+us\s+plau[,.\s]+)?(?:continua|segueix\s+treballant)\s+(?:amb|des\s+de|sobre)?\s*(?:l['’])?(?:[uú]ltima|aquella)\s+tasca\b/iu,
    /^(?:si\s+us\s+plau[,.\s]+)?(?:usa|utilitza|basant-te\s+en)\s+(?:l['’])?(?:[uú]ltim|aquell)\s+(?:resultat|output)\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return {
      name: "list_background_tasks",
      args: { include_completed: true },
      taskControl: { type: "follow_up", message: value },
    };
  }
  if ([
    /^(?:please\s+)?(?:pause|mute|stop)\s+(?:the\s+)?(?:microphone|mic|listening)\b/iu,
    /^(?:por\s+favor[,\s]+)?(?:pausa|silencia)\s+(?:el\s+)?(?:micr[oó]fono|micro|la\s+escucha)\b/iu,
    /^(?:si\s+us\s+plau[,\s]+)?(?:pausa|silencia)\s+(?:el\s+)?(?:micr[oò]fon|micro|l['’]escolta)\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return { name: "pause_voice_input", args: {} };
  }
  if ([
    /^(?:please\s+)?(?:stop|cancel)\s+(?:(?:the|my)\s+)?(?:latest|last|current|most\s+recent|that)\s+(?:background\s+)?task\b/iu,
    /^(?:please\s+)?(?:stop|cancel)\s+what\s+you(?:'re|\s+are)\s+(?:doing|working\s+on)\b/iu,
    /^(?:por\s+favor[,.\s]+)?(?:para|det[eé]n|cancela)\s+(?:la\s+)?(?:[uú]ltima|actual|esa)\s+tarea\b/iu,
    /^(?:si\s+us\s+plau[,.\s]+)?(?:atura|para|cancel[·l]a)\s+(?:l['’])?(?:[uú]ltima|actual|aquella)\s+tasca\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return {
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: { type: "stop", selection: /\b(?:latest|last|most\s+recent)\b|(?:^|[\s'’])[uú]ltim[ao]\b/iu.test(value) ? "latest" : "current" },
    };
  }
  if (isNamedTaskStopRequest(value)) {
    return {
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: { type: "stop", selection: "matching", query: value },
    };
  }
  if ([
    /^(?:please\s+)?(?:stop|cancel)\s+(?:(?:the|my)\s+)?(?:background\s+)?task\b/iu,
    /^(?:por\s+favor[,.\s]+)?(?:para|det[eé]n|cancela)\s+(?:la\s+)?tarea(?:\s+en\s+segundo\s+plano)?\b/iu,
    /^(?:si\s+us\s+plau[,.\s]+)?(?:atura|para|cancel[·l]a)\s+(?:la\s+)?tasca(?:\s+en\s+segon\s+pla)?\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return {
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: { type: "stop", selection: "single" },
    };
  }
  if ([
    /^(?:please\s+)?(?:what\s+are\s+you\s+(?:doing|working\s+on)|what\s+is\s+(?:hermes|it|the\s+(?:latest\s+)?task)\s+(?:doing|looking\s+at|working\s+on)|what\s+happened\s+(?:with|to)\s+(?:the\s+)?(?:latest|last)\s+(?:background\s+)?task|what\s+did\s+(?:the\s+)?(?:latest|last)\s+(?:background\s+)?task\s+(?:find|do)|tell\s+me\s+(?:the\s+)?(?:exact\s+)?result\s+of\s+(?:my\s+)?(?:most\s+recent|latest|last)\s+(?:background\s+)?task)\b/iu,
    /^(?:please\s+)?(?:what(?:'s|\s+is)\s+(?:(?:the|my)\s+)?(?:(?:latest|current)\s+)?(?:background\s+)?task\s+(?:doing|working\s+on|looking\s+at|using|running)|what\s+(?:tool|command|file|repo(?:sitory)?)\s+(?:is\s+)?(?:hermes|it|(?:(?:the|my)\s+)?(?:(?:latest|current)\s+)?(?:background\s+)?task)\s+(?:using|running|reading|editing|looking\s+at)|how\s+is\s+(?:(?:the|my)\s+)?(?:(?:latest|current)\s+)?(?:background\s+)?task\s+(?:going|progressing)|(?:give|show|tell)\s+me\s+(?:an?\s+)?(?:update|progress\s+update)\s+(?:on|for|about)\s+(?:(?:the|my)\s+)?(?:(?:latest|current)\s+)?(?:background\s+)?task)\b/iu,
    /^(?:please\s+)?what(?:'s|\s+is)\s+(?:(?:the|my)\s+)?[\p{L}\p{N}][\s\S]{0,160}?\s+(?:background\s+)?task\s+(?:doing|working\s+on|looking\s+at|using|running)\b/iu,
    /^(?:por\s+favor[,\s]+)?(?:qu[eé]\s+est[aá]\s+haciendo\s+hermes|qu[eé]\s+est[aá]\s+haciendo\s+la\s+(?:u[úu]ltima\s+)?tarea|qu[eé]\s+pas[oó]\s+con\s+la\s+[uú]ltima\s+tarea|dime\s+el\s+resultado\s+de\s+la\s+[uú]ltima\s+tarea)\b/iu,
    /^(?:por\s+favor[,\s]+)?qu[eé]\s+est[aá]\s+haciendo\s+la\s+tarea\s+(?:de|del|sobre)\s+[\p{L}\p{N}][\s\S]{0,160}/iu,
    /^(?:por\s+favor[,\s]+)?(?:qu[eé]\s+(?:herramienta|comando|archivo|repositorio)\s+est[aá]\s+(?:usando|ejecutando|leyendo|editando|mirando)\s+(?:hermes|la\s+(?:[uú]ltima\s+|actual\s+)?tarea)|c[oó]mo\s+va\s+(?:la\s+)?(?:[uú]ltima\s+|actual\s+)?tarea|dame\s+(?:una\s+)?actualizaci[oó]n\s+(?:de|sobre)\s+(?:la\s+)?(?:[uú]ltima\s+|actual\s+)?tarea)\b/iu,
    /^(?:si\s+us\s+plau[,\s]+)?(?:qu[eè]\s+est[aà]\s+fent\s+hermes|qu[eè]\s+est[aà]\s+fent\s+(?:l['’])?[uú]ltima\s+tasca|qu[eè]\s+ha\s+passat\s+amb\s+(?:l['’])?[uú]ltima\s+tasca|digues\s+el\s+resultat\s+de\s+(?:l['’])?[uú]ltima\s+tasca)\b/iu,
    /^(?:si\s+us\s+plau[,\s]+)?(?:quina\s+(?:eina|ordre|comanda|fitxer|repositori)\s+est[aà]\s+(?:utilitzant|executant|llegint|editant|mirant)\s+(?:hermes|(?:l['’])?(?:[uú]ltima\s+|actual\s+)?tasca)|com\s+va\s+(?:la\s+|l['’])?(?:[uú]ltima\s+|actual\s+)?tasca|dona['’]?m\s+(?:una\s+)?actualitzaci[oó]\s+(?:de|sobre)\s+(?:la\s+|l['’])?(?:[uú]ltima\s+|actual\s+)?tasca)\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return {
      name: "list_background_tasks",
      args: { include_completed: true },
      taskQuestion: value,
    };
  }
  if ([
    /^(?:please\s+)?(?:what(?:'s|\s+is)\s+(?:running|happening)|what\s+are\s+you\s+(?:doing|working\s+on)|(?:show|list)\s+(?:me\s+)?(?:my\s+)?(?:background\s+)?tasks|(?:check|give\s+me)\s+(?:the\s+)?(?:background\s+)?task\s+status)\b/iu,
    /^(?:por\s+favor[,\s]+)?(?:qu[eé]\s+est[aá]s\s+haciendo|qu[eé]\s+hay\s+ejecut[aá]ndose|lista\s+(?:mis\s+)?tareas|estado\s+de\s+(?:mis\s+)?tareas)\b/iu,
    /^(?:si\s+us\s+plau[,\s]+)?(?:qu[eè]\s+est[aà]s\s+fent|qu[eè]\s+hi\s+ha\s+en\s+marxa|llista\s+(?:les\s+meves\s+)?tasques|estat\s+de\s+(?:les\s+meves\s+)?tasques)\b/iu,
  ].some((pattern) => pattern.test(value))) {
    return { name: "list_background_tasks", args: { include_completed: true, summary_only: true } };
  }
  if (IN_THE_BACKGROUND.test(value)) {
    if (ASKS_WHAT_IS_RUNNING.test(value)) {
      return { name: "list_background_tasks", args: { include_completed: true, summary_only: true } };
    }
    if (isRequest(value)) return { name: "start_background_task", args: { message: value } };
  }
  return undefined;
}

const IN_THE_BACKGROUND =
  /(?<!\p{L})(?:in\s+(?:the\s+)?background|(?:a|another|new)\s+background\s+task|en\s+(?:segundo\s+plano|background)|en\s+segon\s+pla|en\s+arri[eè]re[-\s]plan|in\s+secondo\s+piano|em\s+segundo\s+plano)(?!\p{L})/iu;

const ASKS_WHAT_IS_RUNNING =
  /^[¿¡\s]*(?:(?:can|could)\s+you\s+)?(?:(?:tell|show)\s+me\s+)?(?:what(?:['’]s|\s+is|\s+are)?|is\s+(?:anything|something)|are\s+there|anything|(?:dime\s+)?qu[eé]\s+(?:hay|est[aá]s?)|hay\s+algo|(?:digue['’]?m\s+)?qu[eè]\s+(?:hi\s+ha|est[aà]s?)|hi\s+ha\s+res)(?!\p{L})[\s\S]*\b(?:running|going\s+on|happening|doing|working|ejecut[aá]ndo(?:se)?|en\s+marcha|haciendo|corriendo|executant(?:-se)?|en\s+marxa|fent)\b/iu;

/** What people say before the request itself. */
const REQUEST_OPENING =
  /^(?:(?:ok(?:ay)?|hey|so|and|now|also|then|well|great|hermes|please|just|let['’]s|let\s+us|go\s+ahead\s+and|(?:can|could|would|will)\s+you|i\s+(?:need|want)\s+you\s+to|i(?:['’]d|\s+would)\s+like\s+you\s+to|vale|oye|y|ahora|tambi[eé]n|luego|bueno|por\s+favor|puedes|podr[ií]as|quiero\s+que|necesito\s+que|d['’]acord|ara|tamb[eé]|si\s+us\s+plau|pots|podries|vull\s+que|necessito\s+que|in\s+(?:the\s+)?background|en\s+(?:segundo\s+plano|background)|en\s+segon\s+pla|en\s+arri[eè]re[-\s]plan|in\s+secondo\s+piano|em\s+segundo\s+plano)(?!\p{L})[\s,.:;¿¡]*)+/iu;

/** A request opens with a verb. These words open a question, a statement or a refusal. */
const NOT_A_REQUEST = new Set((
  "a an the there here this that these those it its i you he she we they my your our some any no not nothing something someone "
  + "what which who whose when where why how is are am was were do does did has have had should shall may might don don't didn didn't never "
  + "stop cancel pause mute tell show list explain "
  + "el la los las un una unos unas hay esto eso esta este esa ese yo tú él ella mi tu su se no nunca nada algo "
  + "qué que cuál cuáles quién cuándo dónde cómo cuánto por es son está están estaba tengo tiene para cancela detén pausa dime muestra enséñame explica lista "
  + "els les hi ha això allò aquest aquesta jo ell ella meu teva seva res què quin quina qui quan on com per és són està estan tinc té atura cancel·la digues digue'm mostra explica llista "
  + "le il est-ce qu'est-ce quel quelle comment pourquoi quand où c'est ce ne je lo gli cosa che quale chi perché come dove è c'è non io o os as há isso qual quem quando onde não eu"
).split(" "));

function isRequest(text: string): boolean {
  const request = text.replace(/^[¿¡\s]+/u, "").replace(REQUEST_OPENING, "");
  // "Do the release check" and "have a look" are requests. "Do you…" and "have you…" are questions.
  if (/^(?:do\s+(?!(?:you|we|i|they|people|these|those|any|not)\b)|have\s+a\s)/iu.test(request)) return true;
  const firstWord = /^[\p{L}·'’-]+/u.exec(request)?.[0].toLocaleLowerCase().replaceAll("’", "'");
  if (firstWord === undefined || NOT_A_REQUEST.has(firstWord)) return false;
  const beforeApostrophe = firstWord.split("'")[0]!; // "there's", "that'll"
  return beforeApostrophe === firstWord || !NOT_A_REQUEST.has(beforeApostrophe);
}

/** Answers from the task list itself, so the voice never adds a result or a state of its own. */
export function answerLocalTaskQuestion(
  question: string,
  toolResponse: Record<string, unknown>,
): string {
  if (toolResponse.ok !== true || toolResponse.truncated === true || !Array.isArray(toolResponse.tasks)) {
    return "I couldn't read all of your tasks. Open the task inbox to see them.";
  }
  const tasks = toolResponse.tasks.filter(isRecord);
  if (tasks.length === 0) return "There are no background tasks.";
  const task = selectTaskForLocalQuestion(question, tasks)?.task;
  if (!task) return "I couldn't find that task. Open the task inbox to see them all.";

  const title = spokenLines(task.title, 120)[0]?.replace(/[.!?…]+$/u, "");
  const name = title ? `Your task “${title}”` : "Your task";
  switch (task.state) {
    case "accepted":
    case "queued":
      return `${name} is waiting to start.`;
    case "running":
      return [`${name} is still running.`, ...spokenLines(nestedText(task.progress, "message"), 200)].join("\n");
    case "stopping":
      return `${name} is stopping.`;
    case "completed":
      return [`${name} is done.`, ...spokenLines(nestedText(task.result, "summary"), MAX_SPOKEN_TASK_CHARS)].join("\n");
    case "failed":
      return [`${name} failed.`, ...spokenLines(nestedText(task.error, "message"), 200)].join("\n");
    case "cancelled":
      return `${name} was stopped.`;
    default:
      return `Hermes lost track of ${name.replace(/^Y/u, "y")}. Check whether it finished before you run it again.`;
  }
}

function nestedText(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function spokenLines(value: unknown, maximumChars: number): string[] {
  if (typeof value !== "string") return [];
  const text = new SpokenText();
  const lines: string[] = [];
  let chars = 0;
  for (const line of [...text.push(value.slice(0, MAX_ROUTED_TEXT_CHARS)), ...text.end()]) {
    chars += line.length;
    if (lines.length > 0 && chars > maximumChars) break;
    lines.push(line);
  }
  return lines;
}

/** "Stop", "quiet" and the like, said to end the speech and not as a question. */
export function isLocalHushRequest(text: string): boolean {
  const value = text.trim().replace(/[\s.!¡,…]+$/u, "").replace(/^[¡\s]+/u, "");
  return /^(?:(?:ok(?:ay)?|vale|d['’]acord)[,\s]+)?(?:(?:please\s+)?(?:stop(?:\s+(?:it|talking|speaking))?|(?:be\s+)?quiet|shut\s+up|enough|never\s*mind|wait|hold\s+on)|para|c[aá]llate|calla|silencio|basta(?:\s+ya)?|espera(?:\s+un\s+momento)?|d[eé]jalo|atura(?:['’]t)?|silenci|prou|espera['’]t|deixa-ho)$/iu
    .test(value);
}

/** Ends an answer that is too long to read aloud, in the language of the answer. */
export function localRestIsInChat(sentence: string): string {
  const words = sentence.toLocaleLowerCase().match(/[\p{L}·'’]+/gu) ?? [];
  const count = (list: string[]) => words.filter((word) => list.includes(word)).length;
  const english = count(["the", "and", "of", "to", "is", "are", "in", "with", "for", "it", "that", "you"]);
  const spanish = count(["el", "los", "las", "y", "del", "es", "son", "con", "una", "un", "por", "para", "que", "de", "la", "en"]);
  const catalan = count(["els", "les", "i", "és", "són", "amb", "una", "un", "per", "que", "de", "la", "el", "al", "a", "hi"]);
  if (Math.max(spanish, catalan) <= english) return "The rest is in the chat.";
  return catalan > spanish ? "La resta és al xat." : "El resto está en el chat.";
}

function selectTaskForLocalQuestion(
  question: string,
  tasks: Record<string, unknown>[],
): { task: Record<string, unknown>; selection: "active" | "finished" | "matching" | "recent" } | undefined {
  const activeStates = new Set(["accepted", "queued", "running", "stopping"]);
  const finishedStates = new Set(["completed", "failed", "cancelled", "unknown"]);
  const title = namedTaskQuestionTitle(question);
  if (title) {
    const named = matchTaskTitle(title, tasks);
    const task = named.status === "matched" ? tasks.find((candidate) => candidate.taskId === named.taskId) : undefined;
    return task ? { task, selection: "matching" } : undefined;
  }
  if (/\b(?:latest|last|most\s+recent)\b|(?:^|[\s'’])[uú]ltim[ao]\b/iu.test(question)) {
    const latest = [...tasks].sort((left, right) => localTaskCreatedAt(right) - localTaskCreatedAt(left))[0];
    return latest ? { task: latest, selection: "recent" } : undefined;
  }
  if (prefersFinishedTask(question)) {
    const task = tasks.find((candidate) =>
      typeof candidate.state === "string" && finishedStates.has(candidate.state));
    if (task) return { task, selection: "finished" };
  } else {
    const task = tasks.find((candidate) =>
      typeof candidate.state === "string" && activeStates.has(candidate.state));
    if (task) return { task, selection: "active" };
  }
  return tasks[0] ? { task: tasks[0], selection: "recent" } : undefined;
}

function namedTaskQuestionTitle(question: string): string | undefined {
  const title = [
    /^(?:please\s+)?what(?:'s|\s+is)\s+(?:(?:the|my)\s+)?(.+?)\s+(?:background\s+)?task\s+(?:doing|working|looking|using|running)\b/iu,
    /qu[eé]\s+est[aá]\s+haciendo\s+la\s+tarea\s+(?:de|del|sobre)\s+(.+)/iu,
    /qu[eè]\s+est[aà]\s+fent\s+la\s+tasca\s+(?:de|d['’]|sobre)\s*(.+)/iu,
  ].map((pattern) => question.match(pattern)?.[1]).find(Boolean)?.trim();
  return title !== undefined && !/^(?:the|my|latest|current|last|most\s+recent)(?:\s+background)?$/iu.test(title) ? title : undefined;
}

export function selectLocalTaskForQuestion(
  question: string,
  toolResponse: Record<string, unknown>,
): string | undefined {
  if (toolResponse.truncated === true) return undefined;
  const tasks = toolResponse.ok === true && Array.isArray(toolResponse.tasks)
    ? toolResponse.tasks.filter(isRecord)
    : [];
  const taskId = selectTaskForLocalQuestion(question, tasks)?.task.taskId;
  return typeof taskId === "string" && TASK_ID_PATTERN.test(taskId) ? taskId : undefined;
}

function prefersFinishedTask(question: string): boolean {
  return /\b(?:result|output|happened|did\s+(?:it|the\s+task)\s+(?:find|do)|resultado|salida|qu[eé]\s+pas[oó]|resultat|sortida|qu[eè]\s+ha\s+passat)\b/iu
    .test(question);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Asks the voice to read this text as it is. Each line is read as soon as the one before is ready. */
export function buildLocalExactSpeechResponse(
  spoken: string,
  purpose: "tool_receipt" | "conversation_answer" = "tool_receipt",
): Record<string, unknown> {
  return {
    conversation: "none",
    instructions: `Say exactly this and nothing else: ${JSON.stringify(spoken)}`,
    output_modalities: ["audio"],
    tools: [],
    tool_choice: "none",
    metadata: {
      hermes_live_purpose: purpose,
      hermes_live_exact_speech: spoken,
    },
  };
}

export function selectLocalStoppableTasks(toolResponse: Record<string, unknown>, selection: "latest" | "current" = "latest"): string[] {
  if (toolResponse.ok !== true || !Array.isArray(toolResponse.tasks)) return [];
  const states = new Set(selection === "current" ? ["accepted", "running"] : ["accepted", "queued", "running"]);
  return toolResponse.tasks.filter(isRecord)
    .filter((task): task is Record<string, unknown> & { taskId: string } =>
      typeof task.taskId === "string" && TASK_ID_PATTERN.test(task.taskId)
      && typeof task.state === "string" && states.has(task.state))
    // Inbox order favors running work. "Latest" means the newest task,
    // independently of that presentation order or its most recent progress.
    .sort((left, right) => localTaskCreatedAt(right) - localTaskCreatedAt(left))
    .map((task) => task.taskId);
}

function localTaskCreatedAt(task: Record<string, unknown>): number {
  return typeof task.createdAt === "number" && Number.isFinite(task.createdAt) ? task.createdAt : 0;
}

export function matchLocalStoppableTask(
  toolResponse: Record<string, unknown>,
  query: string,
): LocalTaskMatch {
  if (toolResponse.ok !== true || !Array.isArray(toolResponse.tasks)) return { status: "not_found" };
  const states = new Set(["accepted", "queued", "running"]);
  const candidates = toolResponse.tasks.filter(isRecord).filter((task) =>
    typeof task.taskId === "string"
    && TASK_ID_PATTERN.test(task.taskId)
    && typeof task.state === "string"
    && states.has(task.state)
    && typeof task.title === "string"
    && task.title.trim().length > 0);
  return matchTaskTitle(query, candidates);
}

export function selectLocalFinishedTask(toolResponse: Record<string, unknown>): string | undefined {
  if (toolResponse.ok !== true || !Array.isArray(toolResponse.tasks)) return undefined;
  const states = new Set(["completed", "failed", "cancelled"]);
  for (const task of toolResponse.tasks) {
    if (!task || typeof task !== "object" || Array.isArray(task)) continue;
    const value = task as Record<string, unknown>;
    if (
      typeof value.taskId === "string"
      && TASK_ID_PATTERN.test(value.taskId)
      && typeof value.state === "string"
      && states.has(value.state)
    ) {
      return value.taskId;
    }
  }
  return undefined;
}

function boundedText(text: string): string | undefined {
  const value = text.trim();
  return value && value.length <= MAX_ROUTED_TEXT_CHARS ? value : undefined;
}

function isNamedTaskStopRequest(value: string): boolean {
  const matched = [
    /^(?:please\s+)?(?:stop|cancel)\s+(?:(?:the|my)\s+)?[\p{L}\p{N}][\s\S]{0,160}?\s+(?:background\s+)?task\b/iu,
    /^(?:por\s+favor[,\s]+)?(?:para|det[eé]n|cancela)\s+(?:la\s+)?tarea\s+(?:de|del|sobre)\s+[\p{L}\p{N}][\s\S]{0,160}/iu,
    /^(?:si\s+us\s+plau[,\s]+)?(?:atura|para|cancel[·l]a)\s+(?:la\s+)?tasca\s+(?:de|d['’]|sobre)\s*[\p{L}\p{N}][\s\S]{0,160}/iu,
  ].some((pattern) => pattern.test(value));
  return matched && taskTitleQueryTokens(value).length > 0;
}

function matchTaskTitle(query: string, tasks: Record<string, unknown>[]): LocalTaskMatch {
  const queryTokens = taskTitleQueryTokens(query);
  if (queryTokens.length === 0) return { status: "not_found" };
  const matches = tasks.filter((task) => {
    if (typeof task.taskId !== "string" || !TASK_ID_PATTERN.test(task.taskId) || typeof task.title !== "string") return false;
    const titleTokens = taskTitleQueryTokens(task.title);
    return queryTokens.every((queryToken) => titleTokens.includes(queryToken));
  });
  if (matches.length === 0) return { status: "not_found" };
  return matches.length === 1
    ? { status: "matched", taskId: matches[0]!.taskId as string }
    : { status: "ambiguous", count: matches.length };
}

const TASK_QUERY_STOP_WORDS = new Set([
  "about", "actual", "actualitzacio", "actualizacion", "and", "archivo", "are", "atura",
  "background", "cancel", "cancela", "cancella", "com", "comanda", "command", "como", "current",
  "dame", "del", "deten", "doing", "dona", "editing", "editando", "editant", "eina", "esta",
  "est", "executant", "ejecutando", "favor", "fent", "file", "fitxer", "for", "give", "going",
  "hermes", "herramienta", "how", "latest", "leyendo", "llegint", "looking", "mirando", "mirant",
  "most", "now", "ordre", "output", "para", "paso", "passat", "plau", "please", "por", "progress",
  "que", "quina", "reading", "recent", "repo", "repository", "repositorio", "result", "resultat",
  "resultado", "right", "running", "salida", "show", "sobre", "sortida", "stop", "task", "tarea",
  "tasca", "tell", "the", "tool", "update", "usando", "using", "utilitzant", "what", "with", "work",
  "working", "you", "happened",
]);

function taskTitleQueryTokens(value: string): string[] {
  const normalized = value.normalize("NFKD").replace(/\p{Mark}/gu, "").toLocaleLowerCase("en-US");
  return [...normalized.matchAll(/[\p{L}\p{N}]+/gu)]
    .map((match) => match[0]!)
    .filter((token) => token.length >= 3 && !TASK_QUERY_STOP_WORDS.has(token));
}
