import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:serviqo/screens/account/account_screen.dart';
import 'package:serviqo/screens/assistant/assistant_screen.dart';
import 'package:serviqo/screens/auth/forgot_password_screen.dart';
import 'package:serviqo/screens/auth/login_otp_screen.dart';
import 'package:serviqo/screens/auth/login_screen.dart';
import 'package:serviqo/screens/auth/role_select_screen.dart';
import 'package:serviqo/screens/auth/signup_profile_screen.dart';
import 'package:serviqo/screens/bidding/available_jobs_screen.dart';
import 'package:serviqo/screens/bidding/job_proposals_screen.dart';
import 'package:serviqo/screens/bidding/proposal_form_screen.dart';
import 'package:serviqo/screens/dashboard/dashboard_screens.dart';
import 'package:serviqo/screens/jobs/job_detail_screen.dart';
import 'package:serviqo/screens/jobs/job_form_screen.dart';
import 'package:serviqo/screens/payments/payment_screens.dart';
import 'package:serviqo/screens/payments/withdraw_screen.dart';
import 'package:serviqo/screens/recommendations/recommendations_screen.dart';
import 'package:serviqo/screens/tracking/communication_screens.dart';
import 'package:serviqo/screens/tracking/customer_tracking_screens.dart';
import 'package:serviqo/screens/worker/worker_profile_screen.dart';
import 'package:serviqo/screens/worker/worker_setup_screen.dart';
import 'package:serviqo/screens/worker/cnic_upload_screen.dart';
import 'package:serviqo/models/service_job.dart';
import 'package:serviqo/services/assistant_service.dart';
import 'package:serviqo/services/auth_service.dart';
import 'package:serviqo/services/payment_service.dart';
import 'package:serviqo/theme/app_theme.dart';

import 'module45_test.dart'
    show FakeDashboardService, FakeJobService, FakeBidService,
        FakeRecommendationService, bid, job;
import 'support/fake_tracking_repository.dart';
import 'support/fonts.dart';
import 'worker_screens_test.dart' show MemoryWorkerService;

class DocumentationPayments extends PaymentService {
  PaymentReceipt get sampleReceipt => PaymentReceipt({
        '_id': 'documentation-payment',
        'reference': 'DOC-SANDBOX-001',
        'receiptNumber': 'DOC-RECEIPT-001',
        'status': 'succeeded',
        'job': {'_id': 'job-sink', 'title': 'Bathroom tap replacement'},
        'customer': {'name': 'Demo Customer'},
        'worker': {'name': 'Demo Worker'},
        'amount': 3200,
        'commissionAmount': 320,
        'workerPayout': 2880,
        'method': 'safepay',
        'isSimulated': true,
        'environment': 'sandbox',
        'createdAt': '2026-12-07T10:00:00Z',
      });

  @override
  Future<({List<PaymentReceipt> payments, PaymentSummary summary})> mine() async =>
      (payments: [sampleReceipt], summary: PaymentSummary({
        'transactions': 1,
        'totalAmount': 3200,
        'totalCommission': 320,
        'totalPayout': 2880,
      }));

  @override
  Future<PaymentQuote> quote(String jobId) async => PaymentQuote({
        'jobTitle': 'Bathroom tap replacement',
        'paid': false,
        'quote': {
          'amount': 3200,
          'commissionRate': 0.1,
          'commissionAmount': 320,
          'workerPayout': 2880,
          'tierLabel': '10% up to PKR 5,000',
          'minimumFeeApplied': false,
        },
        'gateway': {
          'gateway': 'safepay',
          'enabled': true,
          'environment': 'sandbox',
        },
      });
}

class DocumentationPayouts extends PayoutService {
  @override
  Future<PayoutOverview> mine() async => PayoutOverview(
      PayoutBalance({'available': 2880, 'withdrawn': 0, 'pending': 0}),
      [], 500, ['HBL', 'Meezan Bank'], true);
}

class DocumentationAssistant extends AssistantService {
  @override
  Future<AssistantConfig> config() async => AssistantConfig({
        'voice': {'transcription': true, 'speech': true},
        'suggestions': {'en': ['Show my jobs', 'I need a plumber']},
        'maxMessageLength': 1000,
      });
}

void main() {
  setUpAll(() async {
    await preloadBrandFonts();
    final icons = FontLoader('MaterialIcons')
      ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
    await icons.load();
    final fallbackFile = File(r'C:\Windows\Fonts\segoeui.ttf');
    final fallback = FontLoader('Documentation Fallback')
      ..addFont(fallbackFile.readAsBytes().then(ByteData.sublistView));
    await fallback.load();
  });
  final sampleJob = job('job-sink',
      title: 'Kitchen sink leak repair', category: 'Plumbing');
  final electrical = job('job-electrical');
  final pricedJob = ServiceJob({
    ...sampleJob.data,
    'pricingEstimate': {
      'min': 2500,
      'max': 4200,
      'currency': 'PKR',
      'confidence': 'medium',
      'source': 'reference',
      'summary': 'Typical labour for a kitchen sink leak repair.',
      'factors': ['Fitting replacement', 'Plumbing labour'],
    },
  });
  MemoryWorkerService workerProfile() => MemoryWorkerService()
    ..saved.addAll({
      'name': 'Demo Worker',
      'email': 'worker@example.test',
      'city': 'Lahore',
      'serviceCategory': 'Plumbing',
      'experience': 5,
      'skills': ['Pipe fitting', 'Leak detection'],
      'bio': 'Residential plumbing, fitting replacement and leak repairs.',
    });
  final screens = <String, Widget Function()>{
    'fig-4-08a-mobile-login': () => const LoginScreen(),
    'fig-4-08b-mobile-registration': () => const SignupProfileScreen(),
    'fig-4-09a-mobile-worker-dashboard': () => WorkerDashboardScreen(
        service: FakeDashboardService(),
        jobs: FakeJobService([sampleJob]),
        repository: FakeTrackingRepository(worker: true)),
    'fig-4-09b-mobile-customer-dashboard': () => CustomerDashboardScreen(
        jobs: FakeJobService([sampleJob]),
        repository: FakeTrackingRepository()),
    'fig-4-18a-mobile-job-tracking': () => TrackJobScreen(
        repository: FakeTrackingRepository(), jobId: 'job-sink'),
    'fig-4-18b-mobile-messaging': () => ConversationScreen(
        repository: FakeTrackingRepository(), conversationId: 'c-sink', worker: false),
    'fig-4-19-mobile-payment': () => PaymentCheckoutScreen(
        jobId: 'job-sink', service: DocumentationPayments()),
    'fig-4-29a-mobile-password-recovery': () => const ForgotPasswordScreen(),
    'fig-4-29b-mobile-worker-setup': () => WorkerSetupScreen(service: workerProfile()),
    'fig-4-30a-mobile-job-posting': () => JobFormScreen(service: FakeJobService([sampleJob])),
    'fig-4-30b-mobile-job-discovery': () => AvailableJobsScreen(
          service: FakeJobService([sampleJob, electrical])),
    'fig-4-31a-mobile-proposal-form': () => ProposalFormScreen(
          service: FakeBidService(), job: sampleJob),
    'fig-4-31b-mobile-proposal-review': () => JobProposalsScreen(
          jobs: FakeJobService([sampleJob]), jobId: sampleJob.id,
          bids: FakeBidService(jobList: [
            bid('doc-bid-1', 'pending', 3500),
            bid('doc-bid-2', 'pending', 4000, name: 'Second Demo Worker', days: 2),
          ])),
    'fig-4-32a-mobile-notifications': () => NotificationsScreen(
          repository: FakeTrackingRepository(), worker: false),
    'fig-4-32b-mobile-worker-profile': () => WorkerProfileScreen(service: workerProfile()),
    'fig-4-33a-mobile-recommendations': () => RecommendationsScreen(
          jobId: electrical.id, jobs: FakeJobService([electrical]),
          service: FakeRecommendationService()),
    'fig-4-33b-mobile-assistant': () => AssistantScreen(service: DocumentationAssistant()),
    'fig-4-34a-mobile-payment-history': () => PaymentHistoryScreen(service: DocumentationPayments()),
    'fig-4-34b-mobile-withdrawal': () => WithdrawScreen(service: DocumentationPayouts()),
    'fig-4-37a-mobile-home': () => const RoleSelectScreen(),
    'fig-4-37b-mobile-account': () => const AccountScreen(),
    'fig-4-39a-mobile-code-sign-in': () => const LoginOtpScreen(),
    'fig-4-39b-mobile-worker-identity': () => CnicUploadScreen(service: workerProfile()),
    'fig-4-40a-mobile-pricing': () => JobDetailScreen(
        service: FakeJobService([pricedJob]), jobId: pricedJob.id),
    'fig-4-40b-mobile-receipt': () => PaymentReceiptScreen(receipt: DocumentationPayments().sampleReceipt),
  };

  for (final entry in screens.entries) {
    testWidgets(entry.key, (tester) async {
      final folder = Platform.environment['SERVIQO_DOC_FIGURES'];
      expect(folder, isNotNull);
      final boundaryKey = GlobalKey();
      tester.view.physicalSize = const Size(393, 852);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final messenger = TestDefaultBinaryMessengerBinding
          .instance.defaultBinaryMessenger;
      for (final name in ['com.llfbandit.record/messages',
          'xyz.luan/audioplayers.global', 'xyz.luan/audioplayers.global/events']) {
        final channel = MethodChannel(name);
        messenger.setMockMethodCallHandler(channel, (call) async => null);
        addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      }
      const player = MethodChannel('xyz.luan/audioplayers');
      MethodChannel? playerEvents;
      messenger.setMockMethodCallHandler(player, (call) async {
        if (call.method == 'create') {
          final String id = (call.arguments as Map)['playerId'] as String;
          playerEvents = MethodChannel('xyz.luan/audioplayers/events/$id');
          messenger.setMockMethodCallHandler(playerEvents!, (call) async => null);
        }
        return null;
      });
      addTearDown(() {
        messenger.setMockMethodCallHandler(player, null);
        if (playerEvents != null) {
          messenger.setMockMethodCallHandler(playerEvents!, null);
        }
      });
      SharedPreferences.setMockInitialValues({});
      final useWorker = ['worker', 'proposal-form', 'withdrawal', 'job-discovery'].any(entry.key.contains);
      final signedOut = ['login', 'registration', 'recovery', 'mobile-home', 'code-sign-in'].any(entry.key.contains);
      AuthService.instance.user = signedOut ? null : {
        '_id': useWorker ? 'w1' : 'u-customer',
        'role': useWorker ? 'worker' : 'customer',
        'name': useWorker ? 'Demo Worker' : 'Demo Customer',
        'email': useWorker ? 'worker@example.test' : 'customer@example.test',
        'city': 'Lahore',
      };
      addTearDown(() => AuthService.instance.user = null);
      final theme = AppTheme.theme;
      const fallback = ['Documentation Fallback'];
      await tester.pumpWidget(RepaintBoundary(
        key: boundaryKey,
        child: MaterialApp(
          theme: theme.copyWith(
            textTheme: theme.textTheme.apply(fontFamilyFallback: fallback),
            primaryTextTheme: theme.primaryTextTheme.apply(fontFamilyFallback: fallback),
          ),
          debugShowCheckedModeBanner: false,
          home: entry.value(),
        ),
      ));
      await tester.runAsync(() => precacheImage(
          const AssetImage('assets/images/serviqo_logo.png'),
          boundaryKey.currentContext!));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      if (entry.key == 'fig-4-33a-mobile-recommendations') {
        await tester.tap(find.text('Find Recommended Workers'));
        await tester.pumpAndSettle();
        expect(find.text('1. Ahmed Khan'), findsOneWidget);
      }
      if (entry.key == 'fig-4-40a-mobile-pricing') {
        await tester.scrollUntilVisible(find.text('Pricing Advisor'), 250,
            scrollable: find.byType(Scrollable).first);
        await tester.pumpAndSettle();
      }
      await tester.runAsync(() async {
        final boundary = boundaryKey.currentContext!.findRenderObject()!
            as RenderRepaintBoundary;
        final image = await boundary.toImage(pixelRatio: 3);
        final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
        await File('$folder/${entry.key}.png')
            .writeAsBytes(bytes!.buffer.asUint8List());
        image.dispose();
      });
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }
}
