import Foundation

/// A picture that a run draws and that a person would count: a page, or the cover. Pictures of the cast, the places and
/// the looks are no part of a run's count, as on the web.
public enum RunPicture: Sendable, Hashable {
    case page(String)
    case cover

    init?(kind: String?, id: String?) {
        switch (kind, id) {
        case ("page"?, let id?): self = .page(id)
        case ("cover"?, _): self = .cover
        default: return nil
        }
    }
}

/// What the app hears about the work going on in one comic (`server/src/comic/liveAttach.ts`, `shared/comic/events.ts`):
/// only what counts for the line over the tabs. Everything else the server sends is passed over.
public enum LiveWorkNews: Sendable, Equatable {
    public enum Standing: Sendable, Equatable {
        case queued
        case drawing
        case drawn
        case failed
        /// Put back as it was before there was a picture: the run was stopped, or let it go.
        case putBack
    }

    public enum Change: Sendable, Equatable {
        case picture(RunPicture, Standing)
        /// A run of pictures began: its name is the one `run.state` gives it.
        case pictureRun(id: String, pictures: [RunPicture])
        /// Lines recorded so far for the Table read in one language.
        case recording(language: String, done: Int, total: Int)
        /// It ended, and its end brought the last of its lines.
        case recordingEnded(language: String, added: Int)
    }

    /// The stream is open. `revision` counts the comic's changes, so the same one as before means nothing was missed.
    case joined(revision: Int)
    case changed(revision: Int, [Change])
}

/// How the server ended the stream.
public enum LiveWorkEnd: Sendable, Equatable {
    /// Nothing is running any more.
    case settled
    /// Work goes on, and the server closed only because the stream was open for long: ask again.
    case goesOn
}

enum LiveWorkEvent: Equatable {
    case news(LiveWorkNews)
    case end(LiveWorkEnd)

    /// Nil for an event that says nothing here, or that does not read.
    init?(_ event: ServerSentEvent) {
        let decoder = JSONDecoder()
        switch event.name {
        case "hello":
            guard let hello = try? decoder.decode(Hello.self, from: event.data) else { return nil }
            self = .news(.joined(revision: hello.rev))
        case "ops":
            guard let batch = try? decoder.decode(Batch.self, from: event.data) else { return nil }
            self = .news(.changed(revision: batch.rev, batch.ops.flatMap(\.changes)))
        case "done":
            let done = try? decoder.decode(Done.self, from: event.data)
            self = .end(done?.live == nil ? .settled : .goesOn)
        default:
            return nil
        }
    }

    private struct Hello: Decodable { let rev: Int }

    private struct Done: Decodable {
        struct Live: Decodable {}
        let live: Live?
    }

    private struct Batch: Decodable {
        let rev: Int
        let ops: [Op]
    }

    /// One change to the comic. Each part is read on its own, so a kind this version does not know, or one that has
    /// changed its shape, leaves the others as they are.
    private struct Op: Decodable {
        var changes: [LiveWorkNews.Change] = []

        private enum Key: String, CodingKey { case op, target, patch, msg }

        private struct Target: Decodable {
            let kind: String?
            let id: String?
            var picture: RunPicture? { RunPicture(kind: kind, id: id) }
        }

        private struct Render: Decodable { let status: String? }

        private struct Message: Decodable { let cards: [Card]? }

        private struct Card: Decodable {
            private enum Key: String, CodingKey { case type, id, targets }
            private(set) var run: LiveWorkNews.Change?

            init(from decoder: Decoder) throws {
                // Most cards are not runs; only one that is has these three.
                guard let values = try? decoder.container(keyedBy: Key.self),
                      (try? values.decode(String.self, forKey: .type)) == "renders",
                      let id = try? values.decode(String.self, forKey: .id),
                      let targets = try? values.decode([Target].self, forKey: .targets) else { return }
                let pictures = targets.compactMap(\.picture)
                if !pictures.isEmpty { run = .pictureRun(id: id, pictures: pictures) }
            }
        }

        private struct TableRead: Decodable {
            struct Run: Decodable {
                let total: Int
                let done: Int
                let failed: Int?
            }
            struct Clip: Decodable {}
            let lang: String
            let run: Run?
            let clips: [String: Clip?]?
            let hasRun: Bool

            private enum Key: String, CodingKey { case lang, run, clips }

            init(from decoder: Decoder) throws {
                let values = try decoder.container(keyedBy: Key.self)
                lang = try values.decode(String.self, forKey: .lang)
                hasRun = values.contains(.run)
                run = try values.decodeIfPresent(Run.self, forKey: .run)
                clips = try? values.decodeIfPresent([String: Clip?].self, forKey: .clips)
            }
        }

        init(from decoder: Decoder) throws {
            guard let values = try? decoder.container(keyedBy: Key.self),
                  let op = try? values.decode(String.self, forKey: .op) else { return }
            switch op {
            case "render":
                guard let picture = (try? values.decode(Target.self, forKey: .target))?.picture,
                      let status = (try? values.decode(Render.self, forKey: .patch))?.status else { return }
                switch status {
                case "queued": changes = [.picture(picture, .queued)]
                case "rendering": changes = [.picture(picture, .drawing)]
                case "ready", "stale": changes = [.picture(picture, .drawn)]
                case "failed": changes = [.picture(picture, .failed)]
                default: changes = [.picture(picture, .putBack)]
                }
            case "message", "message_patch":
                let message = try? values.decode(Message.self, forKey: op == "message" ? .msg : .patch)
                changes = (message?.cards ?? []).compactMap(\.run)
            case "table_read":
                guard let read = try? values.decode(TableRead.self, forKey: .patch), read.hasRun else { return }
                if let run = read.run {
                    changes = [.recording(language: read.lang, done: run.done + (run.failed ?? 0), total: run.total)]
                } else {
                    let added = (read.clips ?? [:]).values.filter { $0 != nil }.count
                    changes = [.recordingEnded(language: read.lang, added: added)]
                }
            default:
                break
            }
        }
    }
}
