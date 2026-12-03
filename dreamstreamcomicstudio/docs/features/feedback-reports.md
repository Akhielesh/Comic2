# Feedback and bug reports

The feedback form on the comic home page and the report action in the studio use the same inbox. Guests can report a signup problem. Signed-in submissions use the verified account. The reporter may share a 4,000-character description, a rating, a category, the current app area and up to ten screenshots. Only the app area checkbox selects context. Draft text and images stay in the form until the reporter sends or dismisses it.

The form (`components/feedback/FeedbackWidget.tsx`) is built from the ds primitives. The report type is a Segmented radio group (Feedback | Report a bug), never a second filled button beside Send. The context box is the ds Checkbox labelled "Include the page you are on": it names no internal view id, and when ticked the report carries the area's id as before. Screenshots come in through an "Add screenshots" button (it opens the hidden file picker, with an "n of 10" count beside it) or by pasting an image into the panel. A text paste stays text, even when the clipboard also carries a picture of the copied text (Word, Excel and OneNote put one there). A screenshot pasted while others are still preparing waits its turn and is attached with them; one that would take the report past ten is refused with the same "Attach up to 10 screenshots" line as the picker. The button is never disabled, so it keeps a keyboard user's focus: while screenshots prepare it shows as busy and ignores presses, and at ten it is marked unavailable. The "n of 10" count is the button's description, so a screen reader hears "10 of 10" as the reason, and it is polite live text, so each added or removed screenshot is heard. Each thumbnail shows the picture and, on its own row across the tile, "Screenshot n" (whole at 320 px). Its remove button is a 44 px icon button on the picture's corner named "Remove screenshot n", the same words the tile shows; the file name is only the picture's tooltip. The tile does not clip, so that button's focus ring shows on all four sides (only the picture and caption are clipped to the rounded corners). Removing a screenshot never drops focus to the page: it moves to the remove button that takes its place, else the one before it, else "Add screenshots".

The form previews PNG, JPEG and WebP images locally. Each source image may be up to 10 MiB and 16 megapixels. The browser reduces the longest edge to at most 1,920 pixels and sends up to 512 KiB per image. The API independently decodes accepted raster formats, removes embedded metadata and re-encodes as static WebP. Every decode and re-encode holds a slot of the server's three-slot image gate (`withSharpSlot`, `server/src/comic/imageMeasure.ts`) with the shared input limits tightened to 16 megapixels, one page and no corrupt files, so a burst of reports waits behind Studio renders instead of adding memory on top of them. The saved limit is 384 KiB per image and 3.75 MiB per report. File names stay on the device.

## Sending and reviewing

The API assigns each saved report an ID. Retrying the same draft after a timeout returns the same ID. The report text, its receipt and every normalized image commit together. If the API cannot confirm storage, the form keeps the draft open and displays a retry action.

Staff with the admin role can review reports under **Admin → Analytics → Feedback**. Select **Bug reports** or **General reports**, then **View screenshots** to retrieve one attachment at a time. This endpoint verifies admin access and disables caching. The inbox metadata contains the attachment count. Attachments have no public URL.

## Storage and operations

Apply `server/sql/telemetry_feedback.sql` followed by `server/sql/member_feedback_reports.sql`. The API uses its existing server-side Supabase credentials. Service-role access is required to execute the submission function or read either new table. The original inbox remains the source of report text. The new tables inherit the database's backup and restore arrangements.

The API limits submissions to eight per minute per verified account or guest network. Multiple server replicas share this rate limiter when Redis is configured. The database atomically checks retained screenshot bytes and rolling 24-hour allowances of 10 MiB per guest network or 40 MiB per account. The quota index uses a keyed digest. Report rows do not store a guest IP. The default retained image capacity is 1 GiB. Set `FEEDBACK_IMAGE_STORAGE_LIMIT_BYTES=0` to pause new screenshot storage while allowing text reports. Already accepted reports and their screenshots remain available.

Deleting a report through an authorized data-removal process cascades to its receipt and images and frees their capacity. A release rollback can leave both tables in place to preserve accepted reports. Database backup retention also governs the lifetime of removed data in backups.

```sql
select count(*) as reports,
       count(*) filter (where image_bytes > 0) as reports_with_screenshots,
       coalesce(sum(image_bytes), 0) as stored_image_bytes
from public.feedback_report_receipts;
```

The database fixture in `server/sql/tests/member_feedback_reports.test.sql` covers transaction rollback, ten attachments, deduplication, quotas, cascades and role grants. The HTTP tests exercise image re-encoding and the admin read gate using synthetic data.
