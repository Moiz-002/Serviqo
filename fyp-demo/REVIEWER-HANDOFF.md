# Independent review of the Serviqo web authentication pilot

Review this video for COMSATS University Islamabad, Department of Computer Science. The approval decision covers the Module 1 web authentication pilot only.

The delivered MP4 runs 132.20 seconds at 1920×1080 and 30 fps with H.264 video and AAC audio. The functional run passed 10 of 10 cases, and the recording run passed 6 of 6. Media QA checked decoding, levels, and 39 subtitle cues. The producer inspected exported frames, including the logout and administrator sign-in outcomes. Please judge the narration by listening to the final file.

## Evidence

- Watch `output/final/Serviqo-Authentication-Pilot.mp4`. Use `output/final/timeline.json` to find each scene and `output/subtitles/Serviqo-Authentication-Pilot.en.srt` to check timing or wording.
- Compare on-screen AUTH-01 through AUTH-06 outcomes against `output/reports/recording/html/index.html` and its sibling `results.json`. The full functional report under `output/reports/functional` includes AUTH-07 through AUTH-10.
- Inspect `output/raw` if a cut obscures an interaction. `output/qa/checks.json` contains technical checks, and the QA folder contains stills sampled from the final encode.

## Review request

1. Verify that each visible interaction and reported result supports the claim in the narration. Check that role redirects, cookie handling and API status assertions are distinguished correctly.
2. Watch the final MP4 with sound. Review voice clarity, pronunciation of Serviqo and COMSATS, caption readability and synchronization at transitions. Check a small player window as well as full screen.
3. Confirm that passwords stay masked and that only disposable account identifiers appear. Mobile clients and live WhatsApp delivery are outside the pilot. Registration and reset checks use the local development OTP flow.
4. Return an approval recommendation with the relevant timecode, test ID and artifact for each issue. Keep any proposed changes within authentication.
