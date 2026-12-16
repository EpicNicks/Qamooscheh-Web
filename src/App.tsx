import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "./auth/RequireAuth";
import { RequireOnboarded } from "./auth/RequireOnboarded";
import { AppShell } from "./components/layout/AppShell";
import { GraderProvider } from "./grader/GraderProvider";
import { RequireGrader } from "./grader/RequireGrader";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { AboutPage } from "./pages/AboutPage";
import { OnboardingFlow } from "./pages/onboarding/OnboardingFlow";
import { PathPage } from "./pages/PathPage";
import { BasicsPage } from "./pages/BasicsPage";
import { BasicsLessonPage } from "./pages/BasicsLessonPage";
import { CategoryPage } from "./pages/CategoryPage";
import { GlossaryPage } from "./pages/GlossaryPage";
import { GlossaryEntryPage } from "./pages/GlossaryEntryPage";
import { VocabularyReviewPage } from "./pages/VocabularyReviewPage";
import { LessonPage } from "./pages/LessonPage";
import { StoryPage } from "./pages/StoryPage";
import { StoryReaderPage } from "./pages/StoryReaderPage";
import { PracticePage } from "./pages/PracticePage";
import { FlashcardsPage } from "./pages/FlashcardsPage";
import { RacePage } from "./pages/RacePage";
import { RaceBoardsPage } from "./pages/RaceBoardsPage";
import { SavedPracticePage } from "./pages/SavedPracticePage";
import { CheckpointPage } from "./pages/CheckpointPage";
import { ThemesPage } from "./pages/ThemesPage";
import { ThemeBrowsePage } from "./pages/ThemeBrowsePage";
import { ThemeRemixPage } from "./pages/ThemeRemixPage";
import { RepackBuilderPage } from "./pages/RepackBuilderPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { HelpPage } from "./pages/HelpPage";
import { FriendsPage } from "./pages/FriendsPage";
import { FriendProfilePage } from "./pages/FriendProfilePage";
import { LeaguesPage } from "./pages/LeaguesPage";
import { NotFoundPage } from "./pages/NotFoundPage";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/about" element={<AboutPage />} />

      {/* Signed in but enrolled in nothing. A sibling of /login and /register,
          NOT part of the AppShell group: there is no course yet, so a sidebar
          and a course switcher would have nothing to show. */}
      <Route
        path="/onboarding"
        element={
          <RequireAuth>
            <OnboardingFlow />
          </RequireAuth>
        }
      />

      {/* AppShell now carries the sidebar itself (fixed at the left, every
          authenticated page) rather than a separate CourseLayout wrapper —
          which is also what gives every page a way back to the journey,
          not just the ones under /path and /library.

          RequireOnboarded sits INSIDE RequireAuth: "which course are you in"
          is only a question worth asking once we know who is asking, and the
          answer for a signed-out visitor is /login, not /onboarding. */}
      <Route
        element={
          <RequireAuth>
            <RequireOnboarded>
              {/* Under RequireOnboarded: the grader is the active course's, from bootstrap. */}
              <GraderProvider>
                <AppShell />
              </GraderProvider>
            </RequireOnboarded>
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/path" replace />} />
        <Route path="/path" element={<PathPage />} />
        {/* Journey Basics checks its own answers, by option, so it doesn't wait for the grader. */}
        <Route path="/basics" element={<BasicsPage />} />
        <Route path="/basics/:lessonKey" element={<BasicsLessonPage />} />
        <Route path="/library/:category" element={<CategoryPage />} />
        {/* Root lists/accordions the tree; the wildcard route is any leaf entry's term page — GlossaryTree only ever links into it via its full id path, never a bare /glossary/*. */}
        <Route path="/glossary" element={<GlossaryPage />} />
        <Route path="/glossary/*" element={<GlossaryEntryPage />} />
        {/* Three entry points, one page: with no params the page defaults to
            whole-course scope, :unitKey defaults it to that unit, and both
            params default it to that one lesson — VocabularyReviewPage's own
            tabs let the learner move between scopes from any of them. */}
        <Route path="/vocabulary" element={<VocabularyReviewPage />} />
        <Route path="/vocabulary/:unitKey" element={<VocabularyReviewPage />} />
        <Route path="/vocabulary/:unitKey/:skillKey" element={<VocabularyReviewPage />} />
        <Route path="/flashcards" element={<FlashcardsPage />} />
        <Route path="/race" element={<RacePage />} />
        <Route path="/race/boards" element={<RaceBoardsPage />} />
        <Route path="/themes" element={<ThemesPage />} />
        <Route path="/themes/:themeId" element={<ThemeBrowsePage />} />
        {/* Its own top-level path, not /themes/remix — that would be shadowed
            by /themes/:themeId (and make a theme named "remix" unreachable). */}
        <Route path="/theme-remix" element={<ThemeRemixPage />} />
        {/* Pick single Parsles into a box instead of topics; GO! starts the same lesson-less remix route. */}
        <Route path="/repack-builder" element={<RepackBuilderPage />} />
        {/* The screens that grade answers wait for the published grader (RequireGrader). */}
        <Route element={<RequireGrader />}>
          <Route path="/saved-practice" element={<SavedPracticePage />} />
          <Route path="/lesson" element={<LessonPage />} />
          <Route path="/lesson/deep-dive/:lessonKey" element={<LessonPage />} />
          <Route path="/lesson/deep-dive-remix/:lessonKey" element={<LessonPage />} />
          {/* Lesson-less sibling: ?themeIds=a,b from ThemeRemixPage. */}
          <Route path="/lesson/deep-dive-remix" element={<LessonPage />} />
          <Route path="/story/:unitKey/:skillKey" element={<StoryPage />} />
          <Route path="/practice/:unitKey/:skillKey" element={<PracticePage />} />
        </Route>
        {/* Nothing in the reader is graded, so it doesn't wait for the grader. */}
        <Route path="/read/:unitKey/:skillKey" element={<StoryReaderPage />} />
        <Route path="/checkpoint/:unitKey/:skillKey" element={<CheckpointPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="/friends" element={<FriendsPage />} />
        <Route path="/friends/:userId" element={<FriendProfilePage />} />
        <Route path="/leagues" element={<LeaguesPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
