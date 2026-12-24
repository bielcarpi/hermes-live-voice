import { describe, expect, it } from "vitest";
import {
  answerLocalTaskQuestion,
  buildLocalExactSpeechResponse,
  isClearLocalWorkRequest,
  isExplicitLocalDelegationRequest,
  isLocalHushRequest,
  localRestIsInChat,
  localRoutedAction,
  matchLocalStoppableTask,
  refersToEarlierTurn,
  selectLocalFinishedTask,
  selectLocalStoppableTasks,
  selectLocalTaskForQuestion,
} from "../src/adapters/outbound/realtime/huggingface-local-routing.js";

const TASK_A = "task_0123456789abcdef0123456789abcdef";
const TASK_B = "task_fedcba9876543210fedcba9876543210";

describe("managed local voice routing", () => {
  it.each([
    "What's running in the background?",
    "Is anything still running in the background?",
    "Can you tell me what is going on in the background?",
    "¿Qué hay ejecutándose en segundo plano?",
    "Què hi ha en marxa en segon pla?",
    "How many tasks are running in the background?",
    "¿Cuántas tareas hay en segundo plano?",
  ])("lists the tasks for a question about them: %s", (utterance) => {
    expect(localRoutedAction(utterance)?.name).toBe("list_background_tasks");
  });

  it.each([
    "Please delegate this task in the background: inspect the repo.",
    "Could you delegate a background task to run the tests?",
    "Investiga este error en segundo plano, por favor.",
    "Si us plau, treballa en això en segon pla.",
    "Run the tests in the background.",
    "In the background, check the changelog and run the tests.",
    "Can you check the logs in the background?",
    "Can you do the slow release check in the background?",
    "Do the release check in the background.",
    "Could you please have a look at the failing build in the background?",
    "OK, now I want you to look for flaky tests in the background.",
    "While we talk, tidy up the downloads folder in the background.",
    "Start a background task to update the dependencies.",
    "En segundo plano, revisa los registros.",
    "¿Puedes pasar las pruebas en segundo plano?",
    "Vale, pasa las pruebas en segundo plano.",
    "Quiero que ordenes las descargas en segundo plano.",
    "En segon pla, comprova els registres.",
    "Pots passar les proves en segon pla?",
    "Lance les tests en arrière-plan.",
    "Esegui i test in background.",
    "Execute os testes em segundo plano.",
    "Yes, do it in the background.",
    "No, run them in the background.",
    "Um, I want to run the tests in the background.",
    "Why don't you check my email in the background?",
    "Run the tests in the background while I eat.",
    "I need a background task to check the logs.",
    "Keep an eye on the logs in the background.",
    "Sí, hazlo en segundo plano.",
    "Quiero que ejecutes los tests en segundo plano.",
    "Mientras tanto, prepárame un resumen en segundo plano.",
    "Fes-ho en segon pla.",
  ])("recognizes an explicit delegation: %s", (utterance) => {
    expect(isExplicitLocalDelegationRequest(utterance)).toBe(true);
    expect(localRoutedAction(utterance)).toEqual({
      name: "start_background_task",
      args: { message: utterance },
    });
  });

  it.each([
    "What does delegate mean in a background worker?",
    "Should I delegate this task?",
    "Do you think we should inspect it?",
    "Stop talking.",
    "Stop it.",
    "How are you today?",
    "Tell me a joke.",
    "I heard a noise in the background.",
    "There's music in the background.",
    "Do you run things in the background?",
    "Have you got music in the background?",
    "Don't run it in the background.",
    "How do I run a script in the background?",
    "Does it keep going in the background?",
    "¿Qué significa en segundo plano?",
    "No lo hagas en segundo plano.",
    "Hi ha soroll en segon pla.",
    "Sorry, there's noise in the background.",
    "Oh, that's my dog barking in the background.",
    "Actually, what was that in the background?",
    "Music is playing in the background.",
    "Alright, how is that going in the background?",
    "Build is still running in the background.",
    "No, don't run it in the background.",
    "Put some music on in the background.",
    "Tell me a joke while the tests run in the background.",
    "While that runs in the background, tell me about Rome.",
    "I need the tests to run in the background.",
    "Perdona, hay ruido en segundo plano.",
    "Pon música en segundo plano.",
    "No ejecutes los tests en segundo plano.",
    "Cuéntame un chiste mientras se ejecuta en segundo plano.",
  ])("does not turn ordinary or ambiguous speech into a control: %s", (utterance) => {
    expect(isExplicitLocalDelegationRequest(utterance)).toBe(false);
    expect(localRoutedAction(utterance)).toBeUndefined();
  });

  it.each([
    "Inspect the current repository for TODO comments.",
    "Could you please research the latest release notes?",
    "I need you to run the full test suite.",
    "Revisa este repositorio y ejecuta los tests.",
    "Puedes investigar este error?",
    "Pots analitzar aquest error?",
    "Si us plau, comprova els logs.",
  ])("recognizes a clear unbound work request: %s", (utterance) => {
    expect(isClearLocalWorkRequest(utterance)).toBe(true);
  });

  it.each([
    "Do it.",
    "Yes, do that in the background.",
    "Delete that file.",
    "Run them again.",
    "Look into it, please.",
    "Test.",
    "Continue in the background, please.",
    "Hazlo.",
    "Envía eso.",
    "Executa'ls en segon pla.",
  ])("knows that a request points to something said before: %s", (utterance) => {
    expect(refersToEarlierTurn(utterance)).toBe(true);
  });

  it.each([
    "Run the tests.",
    "Check that the tests pass.",
    "Check if it's raining.",
    "Write the docs and send them to me.",
    "Review these three files.",
    "Prepárame un resumen.",
    "How are you today?",
  ])("knows that a request says everything itself: %s", (utterance) => {
    expect(refersToEarlierTurn(utterance)).toBe(false);
  });

  it.each([
    "Can you explain what repository inspection means?",
    "Do you think we should inspect it?",
    "Should we run the tests?",
    "Test, test, one two.",
    "Change of plans, let's talk about dinner.",
    "Search isn't working today.",
    "How are you today?",
    "Tell me a joke.",
  ])("keeps non-work conversation in the realtime model: %s", (utterance) => {
    expect(isClearLocalWorkRequest(utterance)).toBe(false);
  });

  it("routes task status, introspection, microphone, stop, and follow-up controls", () => {
    expect(localRoutedAction("What's running right now?")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: true, summary_only: true },
    });
    expect(localRoutedAction("What are you doing right now?")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: true },
      taskQuestion: "What are you doing right now?",
    });
    expect(localRoutedAction("Pause the microphone, please.")).toEqual({
      name: "pause_voice_input",
      args: {},
    });
    expect(localRoutedAction("Stop the latest background task.")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: { type: "stop", selection: "latest" },
    });
    expect(localRoutedAction("Stop the background task.")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: { type: "stop", selection: "single" },
    });
    expect(localRoutedAction("Stop the repository audit task.")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: false },
      taskControl: {
        type: "stop",
        selection: "matching",
        query: "Stop the repository audit task.",
      },
    });
    expect(localRoutedAction("Use the result of the latest task to prepare the release.")).toEqual({
      name: "list_background_tasks",
      args: { include_completed: true },
      taskControl: {
        type: "follow_up",
        message: "Use the result of the latest task to prepare the release.",
      },
    });
  });

  it.each([
    "What tool is Hermes using right now?",
    "What's the background task doing right now?",
    "How is my current task going?",
    "Give me an update on the latest task.",
    "Qué herramienta está usando Hermes?",
    "Cómo va la tarea actual?",
    "Quina eina està utilitzant Hermes?",
    "Com va la tasca actual?",
    "What is the repository audit task doing?",
    "Qué está haciendo la tarea de auditoría?",
  ])("routes natural task-introspection language: %s", (utterance) => {
    expect(localRoutedAction(utterance)).toEqual({
      name: "list_background_tasks",
      args: { include_completed: true },
      taskQuestion: utterance,
    });
  });

  it("recognizes the core controls in Spanish and Catalan", () => {
    expect(localRoutedAction("Pausa el micrófono.")?.name).toBe("pause_voice_input");
    expect(localRoutedAction("Què està fent Hermes?")?.taskQuestion).toBe("Què està fent Hermes?");
    expect(localRoutedAction("Cancela la última tarea.")?.taskControl).toEqual({
      type: "stop",
      selection: "latest",
    });
    expect(localRoutedAction("Atura la tasca.")?.taskControl).toEqual({
      type: "stop",
      selection: "single",
    });
    expect(localRoutedAction("Usa el último resultado para preparar el release.")?.taskControl)
      .toEqual({ type: "follow_up", message: "Usa el último resultado para preparar el release." });
  });

  it("fails closed for empty and unreasonably large transcripts", () => {
    expect(localRoutedAction("   ")).toBeUndefined();
    expect(isClearLocalWorkRequest("   ")).toBe(false);
    const oversized = `Inspect ${"x".repeat(20_001)}`;
    expect(localRoutedAction(oversized)).toBeUndefined();
    expect(isClearLocalWorkRequest(oversized)).toBe(false);
  });

  it("selects only exact validated task ids in stoppable and finished states", () => {
    const response = {
      ok: true,
      tasks: [
        { taskId: "task_bad", state: "running" },
        { taskId: TASK_A, state: "completed" },
        { taskId: TASK_B, state: "running" },
        { taskId: TASK_A, state: "unknown" },
      ],
    };
    expect(selectLocalStoppableTasks(response)).toEqual([TASK_B]);
    expect(selectLocalFinishedTask(response)).toBe(TASK_A);
    expect(selectLocalStoppableTasks({ ok: false, tasks: response.tasks })).toEqual([]);
    expect(selectLocalFinishedTask({ ok: true, tasks: [{ taskId: "../../secret", state: "completed" }] }))
      .toBeUndefined();
  });

  it("matches a spoken task title only when one validated active task wins", () => {
    const tasks = {
      ok: true,
      tasks: [
        { taskId: TASK_A, state: "running", title: "Audit the repository security boundaries" },
        { taskId: TASK_B, state: "queued", title: "Research the Hermes release notes" },
        { taskId: "task_bad", state: "running", title: "Repository audit decoy" },
      ],
    };
    expect(matchLocalStoppableTask(tasks, "Stop the repository audit task.")).toEqual({
      status: "matched",
      taskId: TASK_A,
    });
    expect(matchLocalStoppableTask(tasks, "Stop the release notes task.")).toEqual({
      status: "matched",
      taskId: TASK_B,
    });
    expect(matchLocalStoppableTask(tasks, "Stop the database migration task.")).toEqual({
      status: "not_found",
    });
    expect(matchLocalStoppableTask({
      ok: true,
      tasks: [
        { taskId: TASK_A, state: "running", title: "Audit backend repository" },
        { taskId: TASK_B, state: "queued", title: "Audit frontend repository" },
      ],
    }, "Stop the repository audit task.")).toEqual({ status: "ambiguous", count: 2 });
  });

  it("selects the newest stoppable task even when the running task is listed first", () => {
    const response = { ok: true, tasks: [
      { taskId: TASK_A, state: "running", createdAt: 100, updatedAt: 300 },
      { taskId: TASK_B, state: "queued", createdAt: 200, updatedAt: 200 },
    ] };
    expect(selectLocalStoppableTasks(response)).toEqual([TASK_B, TASK_A]);
    expect(selectLocalTaskForQuestion("What is the latest task doing?", response)).toBe(TASK_B);
    expect(selectLocalTaskForQuestion("What is the current task doing?", response)).toBe(TASK_A);
    expect(selectLocalStoppableTasks(response, "current")).toEqual([TASK_A]);
    expect(localRoutedAction("Stop the current task.")?.taskControl).toEqual({ type: "stop", selection: "current" });
  });

  it("selects a named task for an introspection follow-up without exposing its id to speech", () => {
    const response = {
      ok: true,
      tasks: [
        { taskId: TASK_A, state: "running", title: "Audit repository security" },
        { taskId: TASK_B, state: "running", title: "Research release notes" },
      ],
    };
    expect(selectLocalTaskForQuestion("What is the release notes task doing?", response)).toBe(TASK_B);
    expect(answerLocalTaskQuestion("What is the release notes task doing?", response))
      .toBe("Your task “Research release notes” is still running.");
  });

  it("does not select an unrelated or ambiguous task for a named question", () => {
    const tasks = [
      { taskId: TASK_A, state: "running", title: "Audit backend repository" },
      { taskId: TASK_B, state: "queued", title: "Audit frontend repository" },
    ];
    for (const question of ["What is the deployment task doing?", "What is the audit task doing?"]) {
      const response = { ok: true, tasks };
      expect(selectLocalTaskForQuestion(question, response)).toBeUndefined();
      expect(answerLocalTaskQuestion(question, response))
        .toBe("I couldn't find that task. Open the task inbox to see them all.");
    }
    expect(selectLocalTaskForQuestion("What is the latest task doing?", { ok: true, tasks })).toBe(TASK_A);
  });

  it("rejects a partial title match and failed inbox reads", () => {
    const tasks = [{ taskId: TASK_A, state: "running", title: "Audit backend repository" }];
    expect(matchLocalStoppableTask({ ok: true, tasks }, "Stop the deployment audit task.")).toEqual({ status: "not_found" });
    expect(selectLocalTaskForQuestion("What is the deployment audit task doing?", { ok: true, tasks })).toBeUndefined();
    expect(selectLocalTaskForQuestion("What is the current task doing?", { ok: false, tasks })).toBeUndefined();
    expect(selectLocalTaskForQuestion("What is the current task doing?", { ok: true, truncated: true, tasks })).toBeUndefined();
    expect(matchLocalStoppableTask({ ok: true, tasks: [{
      taskId: TASK_A, state: "running", title: "Product audit",
    }] }, "Stop the production audit task.")).toEqual({ status: "not_found" });
  });

  it("distinguishes generic latest-task questions from named questions in all routed languages", () => {
    const response = { ok: true, tasks: [
      { taskId: TASK_A, state: "completed", title: "Exact database audit", createdAt: 100 },
      { taskId: TASK_B, state: "running", title: "Release review", createdAt: 200 },
    ] };
    expect(selectLocalTaskForQuestion("Tell me the exact result of my latest background task.", response)).toBe(TASK_B);
    expect(selectLocalTaskForQuestion("¿Qué está haciendo la tarea de database audit?", response)).toBe(TASK_A);
    expect(selectLocalTaskForQuestion("Què està fent la tasca de database audit?", response)).toBe(TASK_A);
  });

  it("asks the voice to read the text as it is", () => {
    expect(buildLocalExactSpeechResponse("Task started.")).toEqual({
      conversation: "none",
      instructions: 'Say exactly this and nothing else: "Task started."',
      output_modalities: ["audio"],
      tools: [],
      tool_choice: "none",
      metadata: { hermes_live_purpose: "tool_receipt", hermes_live_exact_speech: "Task started." },
    });
  });

  it("answers task questions from the task list alone", () => {
    const ask = (task: Record<string, unknown>) =>
      answerLocalTaskQuestion("What is the latest task doing?", { ok: true, tasks: [{ taskId: TASK_A, ...task }] });
    const title = "Check the release.";
    expect(ask({ state: "queued", title })).toBe("Your task “Check the release” is waiting to start.");
    expect(ask({ state: "running", title, progress: { message: "Running **npm test**." } }))
      .toBe("Your task “Check the release” is still running.\nRunning npm test.");
    expect(ask({ state: "stopping", title })).toBe("Your task “Check the release” is stopping.");
    expect(ask({ state: "completed", title, result: { summary: "All 12 tests passed. See https://example.com/ci." } }))
      .toMatch(/^Your task “Check the release” is done\.\nAll 12 tests passed\./u);
    expect(ask({ state: "failed", title, error: { code: "x", message: "The disk is full." } }))
      .toBe("Your task “Check the release” failed.\nThe disk is full.");
    expect(ask({ state: "cancelled", title })).toBe("Your task “Check the release” was stopped.");
    expect(ask({ state: "unknown", title }))
      .toBe("Hermes lost track of your task “Check the release”. Check whether it finished before you run it again.");
    expect(ask({ state: "running", private_path: "/secret/path" })).toBe("Your task is still running.");
  });

  it("keeps a long task result short", () => {
    const summary = "This sentence is here to fill the result. ".repeat(100);
    const spoken = answerLocalTaskQuestion("What was the result of the latest task?", {
      ok: true,
      tasks: [{ taskId: TASK_A, state: "completed", result: { summary } }],
    });
    expect(spoken.length).toBeLessThan(560);
    expect(spoken.endsWith("fill the result.")).toBe(true);
  });

  it("says so when the task list is missing or incomplete", () => {
    const tasks = [{ taskId: TASK_A, state: "running" }];
    for (const response of [{ ok: false }, { ok: true, truncated: true, tasks }, { ok: true }]) {
      expect(answerLocalTaskQuestion("What is it doing?", response))
        .toBe("I couldn't read all of your tasks. Open the task inbox to see them.");
    }
    expect(answerLocalTaskQuestion("What is it doing?", { ok: true, tasks: [] })).toBe("There are no background tasks.");
  });

  it.each([
    "Stop.", "stop", "Stop it!", "Okay, stop.", "Please stop talking.", "Quiet.", "Be quiet", "Shut up", "Wait.",
    "Hold on", "Never mind.", "Enough.", "¡Para!", "Cállate.", "Vale, basta ya.", "Espera un momento.", "Atura't", "Prou!",
  ])("takes %j as a wish for silence", (text) => {
    expect(isLocalHushRequest(text)).toBe(true);
  });

  it.each([
    "Stop the latest task.", "Wait for the build and tell me.", "Para mañana qué tengo?", "Enough about that, what time is it?",
    "Why did it stop?", "Espera al resultado.", "",
  ])("does not take %j as a wish for silence", (text) => {
    expect(isLocalHushRequest(text)).toBe(false);
  });

  it("points to the chat in the language of the answer", () => {
    expect(localRestIsInChat("The build is green and the release is ready for you.")).toBe("The rest is in the chat.");
    expect(localRestIsInChat("El servidor es más rápido y los tests pasan con la nueva versión."))
      .toBe("El resto está en el chat.");
    expect(localRestIsInChat("Els tests passen amb la nova versió i el servidor és més ràpid."))
      .toBe("La resta és al xat.");
    expect(localRestIsInChat("长沙今天晴。")).toBe("The rest is in the chat.");
  });
});
