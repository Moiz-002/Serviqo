# Serviqo design handoff

**COMSATS University Islamabad · Department of Computer Science**  
**Final Year Project · 100% implementation milestone**

This design library documents the implemented Serviqo web and Flutter interfaces. It reconstructs design frames from the running UI using fictional accounts, jobs, messages and payments.

## Import into Figma

1. Extract the ZIP in Windows Explorer. Open **Import into Figma** in the extracted folder.
2. In the Figma file browser, open **Drafts**. Drag the `.sketch` files into the file browser or choose **Import**. Each archive becomes its own Figma design file. Starter allows all four files in Drafts.
3. Open each imported file and use its pages to find a flow. Open **Screen Index.csv** to look up a screen, its platform, and its source route or Flutter fixture.
4. Use **Figtree** and **Noto Naskh Arabic** if Figma prompts you to resolve fonts. The included installers are standard font files with their licenses. Install the TTF files through Windows Explorer. Browser-based Figma may need the Figma font installer for local fonts.
5. For a single custom slide, drag the relevant **Individual SVGs** file onto the canvas. Use the `.sketch` version when you need editable text because SVG text handling can vary by importer.

| File | Contents |
| --- | --- |
| **01 Brand Guide.sketch** | Logos and typography, semantic colors, controls and layout, and Lucide icon artwork |
| **02 Web Desktop.sketch** | Browser screens at 1440 × 960 |
| **03 Web Responsive.sketch** | The corresponding responsive web views at 390 × 844 |
| **04 Flutter App.sketch** | App screens at 393 × 852 |

Use **Screen references** to check the original rendered fixture images against the imported designs. **Brand Assets** contains the project’s original logo art and launcher icon.

## Editability and coverage

- Text, paths, icons and artboards are separate layers in the Sketch documents. Photographs and some rendered effects are bitmap layers. The Flutter frames use editable vector reconstructions of surfaces and icons alongside text from the widget tree. Minor differences in shape, shadows, and text placement can occur.
- Frames represent selected viewport states. The designs have fixed positions. Page scroll, variants, auto layout and interactive prototype links are outside this handoff. External WhatsApp delivery, camera, banking interactions, and OS permission panels are outside the app frames.
- Role-specific areas reflect the features available on each platform. Parameterized screens use representative fixtures. Device, language and system-state permutations are covered only where indexed.
- Use “design handoff reconstructed from the implemented UI” when presenting this package as project documentation.

[Figma’s supported file import instructions](https://help.figma.com/hc/en-us/articles/360041003114-Import-files-to-the-file-browser)
