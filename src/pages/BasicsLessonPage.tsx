import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useBasics } from "../hooks/useBasics";
import { useLocalAppPref } from "../hooks/useLocalAppPref";
import { afterBasicsAnswer, basicsOptionOrder, finishesBasics } from "../domain/basics";
import { findGlossaryByRef, glossaryForCourse } from "../domain/glossaryContent";
import { playSound } from "../domain/sfx";
import type { BasicsSendResult } from "../lib/basicsQueue";
import type { BasicsLesson, BasicsQuestion } from "../types/content";
import { BasicsPlayButton, ScriptText } from "../components/basics/ScriptText";
import { Button } from "../components/common/Button";
import { Spinner } from "../components/common/Spinner";
import { ErrorBanner } from "../components/common/ErrorBanner";
import { SessionProgressBar } from "../components/lesson/SessionProgressBar";
import styles from "../components/basics/Basics.module.css";

/** One Journey Basics lesson, by key. Remounted per lesson, so "Next lesson" starts clean. */
export function BasicsLessonPage() {
  const { lessonKey } = useParams();
  const navigate = useNavigate();
  const { courseCode, lessons, statuses, record, isLoading, isError } = useBasics();

  if (isLoading) return <Spinner label="Opening the lesson…" />;
  if (isError) return <ErrorBanner message="Couldn't load this lesson." />;
  const index = lessons?.findIndex((lesson) => lesson.key === lessonKey) ?? -1;
  if (!lessons || index < 0) {
    return (
      <>
        <ErrorBanner message="This lesson doesn't exist." />
        <Link to="/basics">Back to Journey Basics</Link>
      </>
    );
  }

  const lesson = lessons[index];
  const following = lessons.slice(index + 1).find((later) => !statuses.has(later.key)) ?? null;
  const toList = () => navigate("/basics");
  const toNext = () => (following ? navigate(`/basics/${following.key}`) : toList());

  return (
    <BasicsLessonRun
      key={lesson.key}
      courseCode={courseCode}
      lesson={lesson}
      status={statuses.get(lesson.key)}
      finishesBasics={finishesBasics(lessons, statuses, lesson.key)}
      onComplete={() => record("complete", lesson.key)}
      onSkip={() => {
        void record("skip", lesson.key);
        toNext();
      }}
      onNext={following ? toNext : null}
      onClose={toList}
    />
  );
}

interface RunProps {
  courseCode: string | null;
  lesson: BasicsLesson;
  status: "completed" | "skipped" | undefined;
  /** Completing this lesson leaves every lesson completed: end on the closing screen. Read when the lesson opens. */
  finishesBasics: boolean;
  onComplete: () => Promise<BasicsSendResult>;
  onSkip: () => void;
  onNext: (() => void) | null;
  onClose: () => void;
}

function BasicsLessonRun({ courseCode, lesson, status, finishesBasics, onComplete, onSkip, onNext, onClose }: RunProps) {
  const [cardIndex, setCardIndex] = useState(0);
  const [queue, setQueue] = useState(() => lesson.questions.map((_, i) => i));
  // Counts answers, so a question that comes straight back still mounts afresh.
  const [turn, setTurn] = useState(0);
  const [finished, setFinished] = useState(false);
  const [result, setResult] = useState<BasicsSendResult | null>(null);
  // Captured at the start: the completion itself changes the statuses this comes from.
  const [endsBasics] = useState(finishesBasics);

  const inCards = cardIndex < lesson.cards.length;
  const answered = lesson.questions.length - queue.length;
  const total = lesson.cards.length + lesson.questions.length;

  function onAnswered(correct: boolean) {
    const rest = afterBasicsAnswer(queue, correct);
    setQueue(rest);
    setTurn(turn + 1);
    if (rest.length > 0) return;
    setFinished(true);
    void onComplete().then(setResult);
  }

  if (finished && endsBasics) return <BasicsAllDone result={result} onClose={onClose} />;
  if (finished) return <BasicsFinished courseCode={courseCode} lesson={lesson} result={result} onNext={onNext} onClose={onClose} />;

  return (
    <div className={styles.lesson}>
      <div className={styles.lessonHeader}>
        <button type="button" className={styles.skip} aria-label="Close lesson" onClick={onClose}>
          ✕
        </button>
        <SessionProgressBar completed={cardIndex + answered} total={total} />
        {!status && (
          <button type="button" className={styles.skip} onClick={onSkip}>
            Skip
          </button>
        )}
      </div>
      {inCards ? (
        <BasicsCard
          key={cardIndex}
          courseCode={courseCode}
          card={lesson.cards[cardIndex]}
          label={cardIndex === lesson.cards.length - 1 ? "Try it" : "Next"}
          onNext={() => setCardIndex(cardIndex + 1)}
        />
      ) : (
        <BasicsQuestionView key={turn} courseCode={courseCode} question={lesson.questions[queue[0]]} onAnswered={onAnswered} />
      )}
    </div>
  );
}

function BasicsCard({ courseCode, card, label, onNext }: { courseCode: string | null; card: BasicsLesson["cards"][number]; label: string; onNext: () => void }) {
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <>
      <p className={styles.cardText}>{card.text}</p>
      {card.examples.length > 0 && (
        <ul className={styles.examples}>
          {card.examples.map((example) => (
            <li key={example.show} className={styles.example}>
              <ScriptText courseCode={courseCode} show={example.show} highlight={example.highlight} className={styles.script} />
              {example.romanization && (
                <span className={styles.romanization} lang="fa-Latn" dir="ltr">
                  {example.romanization}
                </span>
              )}
              {example.meaning && <span className={styles.meaning}>{example.meaning}</span>}
              <BasicsPlayButton text={example.show} audio={example.audio} />
            </li>
          ))}
        </ul>
      )}
      {card.more && (
        <div className={styles.more}>
          <button type="button" className={styles.moreToggle} aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
            {moreOpen ? "Show less" : "Learn more"}
          </button>
          {moreOpen && <p className={styles.moreText}>{card.more}</p>}
        </div>
      )}
      <Button onClick={onNext}>{label}</Button>
    </>
  );
}

/** An option with Latin letters in it reads left to right, like the rest of the page; a bare Persian one is set as script. */
const isLatin = (text: string) => /\p{Script=Latin}/u.test(text);

function BasicsQuestionView({ courseCode, question, onAnswered }: { courseCode: string | null; question: BasicsQuestion; onAnswered: (correct: boolean) => void }) {
  const [order] = useState(() => basicsOptionOrder(question));
  const [picked, setPicked] = useState<number | null>(null);
  const [soundEffects] = useLocalAppPref("soundEffects", true);
  const correct = picked === question.answerIndex;

  function pick(option: number) {
    setPicked(option);
    if (soundEffects) playSound(option === question.answerIndex ? "correct" : "wrong");
  }

  return (
    <>
      <p className={styles.prompt}>{question.prompt}</p>
      {question.show && (
        <div className={styles.shown}>
          <ScriptText courseCode={courseCode} show={question.show} highlight={question.highlight} className={styles.script} />
          <BasicsPlayButton text={question.show} audio={question.audio} />
        </div>
      )}
      <div className={styles.options}>
        {order.map((option) => {
          const text = question.options[option];
          const mark = picked === null ? "" : option === question.answerIndex ? styles.right : option === picked ? styles.wrong : "";
          return (
            <button key={option} type="button" className={`${styles.option} ${mark}`} disabled={picked !== null} onClick={() => pick(option)}>
              {isLatin(text) ? text : <ScriptText courseCode={courseCode} show={text} className={styles.optionScript} />}
            </button>
          );
        })}
      </div>
      <p className={styles.verdict} role="status">
        {picked !== null && (
          <>
            <span className={correct ? styles.verdictRight : styles.verdictWrong}>{correct ? "Correct!" : "Not quite. This one will come back."}</span>
            {correct && question.note && ` ${question.note}`}
          </>
        )}
      </p>
      {picked !== null && (
        <Button autoFocus onClick={() => onAnswered(correct)}>
          Continue
        </Button>
      )}
    </>
  );
}

function BasicsFinished({
  courseCode,
  lesson,
  result,
  onNext,
  onClose,
}: {
  courseCode: string | null;
  lesson: BasicsLesson;
  result: BasicsSendResult | null;
  onNext: (() => void) | null;
  onClose: () => void;
}) {
  const guide = findGlossaryByRef(glossaryForCourse(courseCode), lesson.glossaryRef);
  return (
    <div className={styles.finished}>
      <h1>{lesson.title}</h1>
      <p role="status">
        {result?.outcome === "sent" && result.xp > 0 && <span className={styles.xp}>+{result.xp} XP</span>}
        {result?.outcome === "kept" && "Saved on this device. Any XP will be added when you're back online."}
        {result?.outcome === "refused" && "This lesson couldn't be saved. Reload the page and try again."}
      </p>
      {guide && (
        <p>
          <Link to={`/glossary/${lesson.glossaryRef}`}>Read more: {guide.title}</Link>
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose}>
          All lessons
        </Button>
        {onNext && <Button onClick={onNext}>Next lesson</Button>}
      </div>
    </div>
  );
}

/** The closing screen, once, on the completion that leaves every lesson completed (ledger `basics-finish-screen`). */
function BasicsAllDone({ result, onClose }: { result: BasicsSendResult | null; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <div className={styles.finished}>
      <h1>You've finished the basics!</h1>
      <p role="status">
        {result?.outcome === "sent" && result.xp > 0 && <span className={styles.xp}>+{result.xp} XP</span>}
        {result?.outcome === "kept" && "Saved on this device. Any XP will be added when you're back online."}
        {result?.outcome === "refused" && "This lesson couldn't be saved. Reload the page and try again."}
      </p>
      <p>Well done. You can read the script now, letters, vowel marks and all. That's a real step, and it will make every Parsle easier.</p>
      <p>Head back to the Journey and keep going. Basics stays here whenever you'd like to go over a letter or a mark again.</p>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose}>
          All lessons
        </Button>
        <Button autoFocus onClick={() => navigate("/path")}>
          Back to the Journey
        </Button>
      </div>
    </div>
  );
}
