from pathlib import Path
import sys

here = Path(__file__).resolve().parent
root = here.parents[1]
starter = (root / "docs/section-4.5/capture.mobile.dart").read_text(encoding="utf-8")
imports = [
    "auth/error_state_screen", "auth/signup_verify_phone_screen",
    "auth/signup_password_screen", "auth/signup_success_screen",
    "onboarding/onboarding_screen", "splash/splash_screen", "settings/settings_screen",
    "jobs/jobs_screen", "bidding/my_proposals_screen", "bidding/bidding_widgets",
    "tracking/worker_tracking_screens", "worker/worker_reviews_screen",
]
entry = "import 'dart:convert';\n" + "".join(
    f"import 'package:serviqo/screens/{name}.dart';\n" for name in imports
) + starter
entry = entry.replace("void main() {", (here / "native_layers.dart").read_text(encoding="utf-8") + "\nvoid main() {", 1)
extra = r"""
    'intro-onboarding': () => const OnboardingScreen(),
    'splash': () => const SplashScreen(),
    'signup-verify': () => const SignupVerifyPhoneScreen(),
    'signup-password': () => const SignupPasswordScreen(),
    'signup-success': () => const SignupSuccessScreen(),
    'password-reset': () => const SignupPasswordScreen(),
    'error-state': () => const ErrorStateScreen(),
    'settings': () => const SettingsScreen(),
    'worker-reviews': () => WorkerReviewsScreen(service: workerProfile(), workerId: 'worker'),
    'worker-public': () => WorkerPublicProfileScreen(service: FakeRecommendationService(), workerId: 'w1'),
    'customer-jobs': () => JobsScreen(service: FakeJobService([sampleJob, electrical])),
    'customer-job-detail': () => JobDetailScreen(service: FakeJobService([pricedJob]), jobId: pricedJob.id),
    'worker-job-detail': () => WorkerJobDetailScreen(jobs: FakeJobService([sampleJob]), bids: FakeBidService(), jobId: sampleJob.id),
    'worker-proposals': () => MyProposalsScreen(service: FakeBidService(mineList: [
      bid('doc-bid-1', 'pending', 3500, forJob: sampleJob),
      bid('doc-bid-2', 'accepted', 4200, forJob: electrical),
    ])),
    'worker-proposal-detail': () => MyProposalDetailScreen(proposal: bid('doc-bid-1','pending',3500,forJob:sampleJob)),
    'customer-proposal-detail': () => ProposalDetailScreen(args: ProposalArgs(sampleJob, bid('doc-bid-1','pending',3500))),
    'compare-proposals': () => CompareProposalsScreen(args: ProposalArgs(sampleJob,
      bid('doc-bid-1','pending',3500), [bid('doc-bid-1','pending',3500),bid('doc-bid-2','pending',4200,name:'Second Demo Worker')])),
    'confirm-selection': () => ConfirmSelectionScreen(service: FakeBidService(), args: ProposalArgs(sampleJob,bid('doc-bid-1','pending',3500))),
    'customer-active-jobs': () => ActiveJobsScreen(repository: FakeTrackingRepository()),
    'worker-assigned-jobs': () => AssignedJobsScreen(repository: FakeTrackingRepository(worker:true)),
    'worker-assigned-detail': () => AssignedJobDetailScreen(repository: FakeTrackingRepository(worker:true),jobId:'job-fan'),
    'worker-update-status': () => UpdateJobStatusScreen(repository: FakeTrackingRepository(worker:true),jobId:'job-fan'),
    'worker-mark-completion': () => MarkCompletedScreen(repository: FakeTrackingRepository(worker:true),jobId:'job-fan'),
    'messages-inbox': () => MessagesInboxScreen(repository: FakeTrackingRepository(),worker:false),
    'customer-confirm-completion': () => ConfirmCompletionScreen(repository: FakeTrackingRepository(),jobId:'job-fan'),
    'customer-job-completed': () => JobCompletedScreen(repository: FakeTrackingRepository(),jobId:'job-switch'),
    'customer-job-history': () => JobHistoryScreen(repository: FakeTrackingRepository(),jobId:'job-switch'),
"""
entry = entry.replace("final screens = <String, Widget Function()>{", "final screens = <String, Widget Function()>{\n" + extra)
entry = entry.replace(
    "home: entry.value(),",
    """onGenerateRoute: (settings) => MaterialPageRoute<void>(
            settings: settings, builder: (_) => const SizedBox.shrink()),
          onGenerateInitialRoutes: (_) => [MaterialPageRoute<void>(
            settings: RouteSettings(arguments: {
              'phone': '+923009000123', 'userId': 'synthetic-registration',
              if (entry.key == 'password-reset') 'reset': true,
            }),
            builder: (_) => entry.value(),
          )],""",
)
entry = entry.replace(
    """      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      if (entry.key == 'fig-4-33a""",
    """      if (entry.key == 'intro-onboarding') {
        await tester.runAsync(() => precacheImage(
            const AssetImage('assets/images/hero_image_1.png'), boundaryKey.currentContext!));
      }
      if (entry.key == 'splash') {
        await tester.pump(const Duration(milliseconds: 1100));
      } else {
        await tester.pumpAndSettle();
      }
      expect(tester.takeException(), isNull);
      if (entry.key == 'fig-4-33a""",
)
entry = entry.replace(
    "      await tester.runAsync(() async {\n        final boundary =",
    """      final text = designText(tester);
      await tester.runAsync(() async {
        await File('$folder/${entry.key}.json').writeAsString(jsonEncode(text));
        final boundary =""",
)
entry = entry.replace(
    "      await tester.pumpWidget(const SizedBox.shrink());\n      await tester.pumpAndSettle();",
    """      await tester.pumpWidget(const SizedBox.shrink());
      if (entry.key == 'splash') await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();""",
)
entry = "import 'package:serviqo/services/realtime_service.dart';\n" + entry
entry = entry.replace(
    "      await tester.pumpWidget(const SizedBox.shrink());",
    "      await tester.pumpWidget(const SizedBox.shrink());\n"
    "      RealtimeService.instance.disconnect();",
)
Path(sys.argv[1]).write_text(entry, encoding="utf-8")
