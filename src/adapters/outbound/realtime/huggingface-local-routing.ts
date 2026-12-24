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
  // "Test, test, one two" is someone trying the microphone.
  if (!value || !spokenRequest(value)) return false;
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
    // "Tell me a joke while the tests run in the background" is about something else.
    const main = value.replace(/^[¿¡\s]+/u, "").replace(LEADING_CLAUSE, "").replace(TRAILING_CLAUSE, "");
    if (IN_THE_BACKGROUND.test(main) && spokenRequest(main)) {
      return { name: "start_background_task", args: { message: value } };
    }
  }
  return undefined;
}

/** "Do that", "send it", "hazlo": what the user means was said before. */
export function refersToEarlierTurn(text: string): boolean {
  return spokenRequest(text)?.refersBack === true;
}

const IN_THE_BACKGROUND =
  /(?<!\p{L})(?:in\s+(?:the\s+)?background|(?:a|another|new)\s+background\s+task|en\s+(?:segundo\s+plano|background)|en\s+segon\s+pla|en\s+arri[eè]re[-\s]plan|in\s+secondo\s+piano|em\s+segundo\s+plano)(?!\p{L})/iu;

const ASKS_WHAT_IS_RUNNING =
  /^[¿¡\s]*(?:(?:how\s+many|which|what|cu[aá]ntas|qu[eé]|quantes|quines)\s+(?:background\s+)?(?:tasks|tareas|tasques)(?!\p{L})|(?:(?:can|could)\s+you\s+)?(?:(?:tell|show)\s+me\s+)?(?:what(?:['’]s|\s+is|\s+are)?|is\s+(?:anything|something)|are\s+there|anything|(?:dime\s+)?qu[eé]\s+(?:hay|est[aá]s?)|hay\s+algo|(?:digue['’]?m\s+)?qu[eè]\s+(?:hi\s+ha|est[aà]s?)|hi\s+ha\s+res)(?!\p{L})[\s\S]*\b(?:running|going\s+on|happening|doing|working|ejecut[aá]ndo(?:se)?|en\s+marcha|haciendo|corriendo|executant(?:-se)?|en\s+marxa|fent)\b)/iu;

const LEADING_CLAUSE = /^(?:while|whilst|when|as\s+soon\s+as|once|after|mientras|cuando|mentre|quan)(?!\p{L})[^,]{1,120},\s*/iu;
const TRAILING_CLAUSE = /[\s,](?:while|whilst|mientras|mentre)(?!\p{L})[\s\S]*$/iu;

/** What people say before the request itself. */
const REQUEST_OPENING = new RegExp(`^(?:(?:${[
  "ok(?:ay)?|hey|hi|oh|ah|um+|uh+|hmm+|so|and|but|now|also|then|well|great|perfect|cool|nice|thanks|thank\\s+you|sorry|actually|maybe|perhaps",
  "yes|yeah|yep|yup|sure|(?:all\\s*)?right|alright|fine|good|please|just|hermes|meanwhile|in\\s+the\\s+meantime|after\\s+that|first|next",
  "no(?=\\s*[,.;:!])|let['’]s|let\\s+us|go\\s+ahead(?:\\s+and)?|go\\s+and|(?:can|could|would|will)\\s+you|why\\s+don['’]t\\s+you",
  "(?:i|we)\\s+(?:need|want)\\s+(?:you\\s+)?to|(?:i|we)(?:['’]d|\\s+would)\\s+like\\s+(?:you\\s+)?to|(?:i|we)\\s+(?:should|have\\s+to)",
  "(?:(?:i|we)\\s+(?:need|want)\\s+)?(?:a|another|(?:a\\s+)?new)\\s+background\\s+task(?:\\s+(?:to|that))?",
  "si\\s+us\\s+plau|vale|oye|y|pero|ahora|tambi[eé]n|luego|despu[eé]s|bueno|bien|s[ií]|claro|venga|perfecto|genial|gracias|perdona|mientras\\s+tanto|por\\s+favor",
  "me\\s+puedes|me\\s+podr[ií]as|puedes|podr[ií]as|quiero(?:\\s+que)?|quisiera|necesito(?:\\s+que)?|me\\s+gustar[ií]a(?:\\s+que)?|vamos\\s+a",
  "d['’]acord|ara|tamb[eé]|despr[eé]s|b[eé]|perfecte|gr[aà]cies|perdoneu?|mentrestant|em\\s+pots|em\\s+podries|pots|podries",
  "vull(?:\\s+que)?|necessito(?:\\s+que)?|m['’]agradaria(?:\\s+que)?|oui|s['’]il\\s+(?:te|vous)\\s+pla[iî]t|peux-tu|per\\s+favore|puoi|sim|voc[eê]\\s+pode",
  "in\\s+(?:the\\s+)?background|en\\s+(?:segundo\\s+plano|background)|en\\s+segon\\s+pla|en\\s+arri[eè]re[-\\s]plan|in\\s+secondo\\s+piano|em\\s+segundo\\s+plano",
].join("|")})(?!\\p{L})[\\s,.:;!¿¡…-]*)+`, "iu");

const ENGLISH_WORK = new Set((
  "add analyse analyze archive arrange assemble audit back benchmark book browse build calculate call change check clean clear clone collect "
  + "commit compare compile compress compute continue convert copy count crawl create debug delegate delete deploy design diagnose do document download draft edit email "
  + "examine execute export extract fetch figure fill filter find finish fix format gather generate get grab group handle implement import improve "
  + "index inspect install investigate launch lint make measure merge migrate monitor move open optimize order organise organize plan port prepare "
  + "process produce profile prototype publish pull push put read rebuild reboot record redo refactor refresh reinstall release remove rename render reorganize repair "
  + "replace reproduce rerun research reset restart restore resume retry review rewrite run save scan schedule scrape search send set solve sort split "
  + "start submit summarise summarize sync test tidy trace track train transcribe transform translate try uninstall update upgrade upload use "
  + "validate verify watch work wrap write zip"
).split(" "));

/** Verbs that only ask for work together with the next words. */
const ENGLISH_WORK_PHRASE =
  /^(?:look\s+(?:into|at|for|up|over|through)|take\s+(?:a\s+(?:\p{L}+\s+)?look|care)|have\s+a\s+(?:\p{L}+\s+)?(?:look|go)|keep\s+(?:an\s+eye|track|checking|watching|monitoring|looking)|go\s+(?:through|over))(?!\p{L})/iu;

const ROMANCE_WORK = new RegExp(`^(?:${[
  // Spanish and Catalan, without accents: revisa, revisar, revise, revises, revisi, revisis
  "(?:actuali[tz]|actualic|analiz|analitz|analic|anot|apunt|arregl|arranc|arranqu|audit|borr|busc|busqu|calcul|cambi|canvi|carreg|carregu|carg|cargu|"
    + "clon|compar|compil|complet|comprov|comprueb|comprob|configur|consult|control|copi|deleg|delegu|descarreg|descarregu|descarg|descargu|despleg|desplieg|despliegu|"
    + "document|edit|ejecut|elabor|elimin|empez|empiez|empiec|encarg|encarregu|envi|esborr|escane|escanej|examin|execut|export|extra|filtr|"
    + "gener|gestion|grab|guard|import|inici|inspeccion|instal|install|investig|investigu|lanz|lanc|limpi|list|llanc|llenc|mand|mejor|"
    + "migr|mir|modific|modifiqu|monitoriz|mont|munt|neteg|netej|optimiz|orden|organiz|organitz|organic|pas|pass|planific|planifiqu|prepar|prob|prueb|prov|"
    + "public|publiqu|recopil|redact|refactoriz|reinici|renombr|reserv|revis|sac|saqu|sincroniz|supervis|termin|trabaj|treball|"
    + "tradu|transcrib|usa|utiliz|utilitz|valid|verific|verifiqu|vigil)(?:a|ar|e|es|i|is|o)",
  "crea|crear|crei|creis|abre|abrir|abras|anade|anadir|anadas|cierra|cerrar|construye|construir|construyas|construeix|construeixis|convierte|convertir|corre|correr|corras|"
    + "corrige|corregir|corrijas|corregeix|escribe|escribir|escribas|escriu|escriure|escriguis|extrae|extraer|fes|fer|facis|haz|hacer|hagas|"
    + "lee|leer|leas|llegeix|llegir|llegeixis|mueve|mover|muevas|obre|obrir|obris|pon|poner|pongas|posa|posar|recoge|recoger|resume|resumir|resumas|"
    + "resumeix|resumir|sube|subir|subas|traduce|traducir|traduzcas|tradueix|traduir",
  // French, Italian and Portuguese
  "analyse|analyser|cherche|chercher|compile|compiler|corrige|corriger|cree|creer|ecris|ecrire|envoie|envoyer|execute|executer|fais|faire|installe|installer|"
    + "lance|lancer|lis|lire|nettoie|nettoyer|ouvre|ouvrir|prepare|preparer|resumer|telecharge|telecharger|traduis|traduire|trouve|trouver|verifie|verifier",
  "aggiorna|aggiornare|analizza|analizzare|apri|avvia|avviare|cerca|cercare|controlla|controllare|correggi|crea|creare|esegui|eseguire|fai|fare|installa|installare|invia|inviare|"
    + "leggi|leggere|lancia|lanciare|prepara|preparare|riassumi|scarica|scaricare|scrivi|scrivere|traduci|verifica|verificare",
  "abra|analise|atualize|baixe|compile|corrija|crie|envie|escreva|execute|faca|fazer|instale|leia|procure|resuma|revise|rode|rodar|teste|traduza|verifique",
].join("|")})$`, "u");

const ROMANCE_OBJECT = /(?:(?:me|te|se|nos)?(l[aoe]s?)|me|nos|[-'](?:me|m|la|lo|les|los|ls|l|hi|ho|en)(?:[-'](ho|la|lo|les|los|ls|l))?)$/u;

/** The request in what someone said, or undefined for a question, a remark or a refusal. */
function spokenRequest(text: string): { refersBack: boolean } | undefined {
  const request = text.replace(/^[¿¡\s]+/u, "").replace(REQUEST_OPENING, "");
  const token = /^[\p{L}·'’-]+/u.exec(request)?.[0];
  if (!token) return undefined;
  const rest = request.slice(token.length);
  // "Build is stuck in the background" and "Search isn't working" say something. They don't ask for it.
  if (/^\s*,|^\s+(?:of|is|isn['’]t|are|aren['’]t|was|were|has|hasn['’]t|have|will|won['’]t|keeps|es|est[aá]n?|ha|han|[eé]s|s[oó]n)(?!\p{L})/iu.test(rest)) {
    return undefined;
  }
  // "Continue in the background" and a plain "Check" need the turn before as well.
  const bare = !/\p{L}/u.test(rest.replace(IN_THE_BACKGROUND, "").replace(/(?<!\p{L})(?:please|now|again|por\s+favor|ahora|si\s+us\s+plau|ara)(?!\p{L})/giu, ""));
  const refersBack = bare || EARLIER_OBJECT.test(rest);
  const word = token.normalize("NFD").replace(/[\p{Mark}·]/gu, "").replaceAll("’", "'").toLocaleLowerCase("en-US");
  if (ENGLISH_WORK_PHRASE.test(request)) return { refersBack: EARLIER_OBJECT.test(request.replace(ENGLISH_WORK_PHRASE, "")) };
  if (ENGLISH_WORK.has(word)) {
    // "Do you…" and "do not…" aren't requests, and "put some music on" isn't work.
    if (word === "do" && /^\s+(?:you|we|i|they|people|not)(?!\p{L})/iu.test(rest)) return undefined;
    return word === "put" && !refersBack ? undefined : { refersBack };
  }
  if (ROMANCE_WORK.test(word)) return /^po[ns]/u.test(word) && !refersBack ? undefined : { refersBack };
  const object = ROMANCE_OBJECT.exec(word);
  if (object && ROMANCE_WORK.test(word.slice(0, object.index))) {
    const pronoun = object[1] ?? object[2] ?? /[-'](la|lo|les|los|ls|l|ho)$/u.exec(object[0])?.[1];
    return { refersBack: refersBack || pronoun !== undefined };
  }
  return undefined;
}

/** The object of a request, when it's only a pointer to something said before. */
const EARLIER_OBJECT = new RegExp(`^\\s*(?:(?:up|out|on|over|into|at|for|through|with|en|con|amb|sobre)\\s+)?(?:${[
  "(?:it|them|those|both|all\\s+of\\s+(?:it|them|that|this))(?!['’]?\\p{L})",
  "that(?!['’]?\\p{L})(?!\\s+(?:the|a|an|my|our|your|all|every|each|it|we|they|there|no|nothing|everything|nobody)(?!\\p{L}))",
  "(?:this|these|the\\s+same)(?=\\s*(?:$|[.,;:!?]|(?:again|now|later|too|first|please|and|for|in|on|to|with|while|when)(?!\\p{L})))",
  "(?:eso|esto|aquello|esos?|esas?|aquel(?:la)?|aix[oò]|all[oò]|aquell(?:a|s|es)?|[cç]a|cela|questo|quello|isso|isto)(?!\\p{L})",
].join("|")})`, "iu");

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
