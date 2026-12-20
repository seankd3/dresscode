// The backdrop plugin: SPEC.md is its design, specs/smoothness.md its cost.
// What only the code says: Hyprland 0.57's internals it leans on, cited
// beside each use, and the GL state it borrows (SGuest).

#define WLR_USE_UNSTABLE

#include <hyprland/src/Compositor.hpp>
#include <hyprland/src/config/ConfigValue.hpp>
#include <hyprland/src/workspace/HLWorkspace.hpp>
#include <hyprland/src/desktop/state/Fadeout.hpp>
#include <hyprland/src/desktop/state/FadingOutState.hpp>
#include <hyprland/src/desktop/state/FocusState.hpp>
#include <hyprland/src/desktop/state/WindowState.hpp>
#include <hyprland/src/desktop/view/LayerSurface.hpp>
#include <hyprland/src/desktop/view/window/Window.hpp>
#include <hyprland/src/desktop/view/window/WindowEffectsController.hpp>
#include <hyprland/src/desktop/view/window/WindowPresentation.hpp>
#include <hyprland/src/event/EventBus.hpp>
#include <hyprland/src/ipc/s1/S1.hpp>
#include <hyprland/src/managers/SessionLockManager.hpp>
#include <hyprland/src/managers/fullscreen/FullscreenController.hpp>
#include <hyprland/src/managers/input/InputManager.hpp>
#include <hyprland/src/output/Monitor.hpp>
#include <hyprland/src/plugins/PluginAPI.hpp>
#include <hyprland/src/render/OpenGL.hpp>
#include <hyprland/src/render/Renderer.hpp>
#include <hyprland/src/render/SceneResources.hpp>
#include <hyprland/src/render/Shader.hpp>
#include <hyprland/src/render/WindowRenderPresentation.hpp>
#include <hyprland/src/render/decorations/IHyprWindowDecoration.hpp>
#include <hyprland/src/render/pass/PassElement.hpp>
#include <hyprland/src/render/shaders/Shaders.hpp>
#include <hyprland/src/state/MonitorState.hpp>
#include <hyprland/src/state/workspace/State.hpp>

#include <hyprland/src/render/Framebuffer.hpp>
#include <hyprland/src/output/MonitorResources.hpp>
#include <GLES3/gl32.h>
#include <cairo/cairo.h>
#include <hyprgraphics/image/Image.hpp>
#include "bridge.hpp"
#include "bridge.inc"
#include <fcntl.h>
#include <poll.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#include <array>
#include <chrono>
#include <charconv>
#include <cstring>
#include <deque>
#include <cmath>
#include <filesystem>
#include <format>
#include <fstream>
#include <map>
#include <numbers>
#include <numeric>
#include <print>
#include <regex>
#include <sstream>
#include <unordered_map>

using namespace Render::GL;

namespace {

    using Clock = std::chrono::steady_clock;

    // A span of the clock in seconds.
    double seconds(Clock::duration d) {
        return std::chrono::duration<double>(d).count();
    }

    using enum Desktop::View::IGeometric::eGeometricValueType;

    constexpr double FOCUS_EASE  = 0.32; // seconds
    // The glass settles onto a newly focused window over this long; with
    // nothing focused, the focused box is everywhere, so every pane is.
    constexpr double               FOCUS_GLASS = 0.16; // seconds
    constexpr std::array<float, 4> EVERYWHERE{-1e6F, -1e6F, 2e6F, 2e6F};
    // A window's velocity eases over this long, so one late frame does not
    // spike it.
    constexpr double VELOCITY_EASE = 0.08; // seconds
    // What happened lately (specs/depth.md, part 1): the last IMPULSES things,
    // each gone IMPULSE_LIFE after it happened. Kinds as contract.glsl names them.
    constexpr size_t IMPULSES     = 32;
    constexpr double IMPULSE_LIFE = 3.0; // seconds
    enum eImpulse : int {
        IMPULSE_OPEN = 1,
        IMPULSE_CLOSE,
        IMPULSE_LAND,
        IMPULSE_FOCUS,
    };
    // colors.toml's background shades, in the order glass.glsl's layers of
    // glass take them (CINEMA_BACKGROUNDS): the background first.
    constexpr std::array<std::string_view, 4> SHADES{"background", "lighter_background", "dark_background", "darker_background"};
    // A pane's surface (glass.glsl, SPEC.md "The pane's surface"): its tooth
    // (amplitude, cell px, stretch across the light, order toward a
    // lattice), its specular and gloss, its rim (+ glint, - falloff) and rim
    // width in px, the key light's angle (degrees counterclockwise from the
    // right), how far the frost splits at the rim (refract), and how much
    // its ground glows in the accent (emission). Without a key, flat. Its
    // values are data: the theme's settings over its material's
    // (materials.hpp, materials/*.toml).
    struct SMaterial {
        float tooth = 0, toothScale = 1, toothStretch = 0, toothOrder = 0, specular = 0, gloss = 0, rim = 0, rimWidth = 4, light = 135, refract = 0, emission = 0;
        bool  operator==(const SMaterial&) const = default;
    };
    // Each key, its field and its range.
    struct SMaterialKey {
        std::string_view key;
        float SMaterial::*field;
        float            low, high;
    };
    constexpr std::array<SMaterialKey, 11> MATERIAL_KEYS{{
        {"tooth", &SMaterial::tooth, 0, 1},
        {"tooth_scale", &SMaterial::toothScale, 1, 32},
        {"tooth_stretch", &SMaterial::toothStretch, 0, 1},
        {"tooth_order", &SMaterial::toothOrder, 0, 1},
        {"specular", &SMaterial::specular, 0, 1},
        {"gloss", &SMaterial::gloss, 0, 1},
        {"rim", &SMaterial::rim, -1, 1},
        {"rim_width", &SMaterial::rimWidth, 1, 64},
        {"light_angle", &SMaterial::light, 0, 360},
        {"refract", &SMaterial::refract, 0, 1},
        {"emission", &SMaterial::emission, 0, 1},
    }};
    // What the glass shows of a theme: its background shades and the hold
    // its muted text needs on them (glass.glsl, cinemaLimit(): side, limit,
    // grey), its glass, its pane's surface and its accent. A theme switch
    // cross-fades from one to the next (SPEC.md, "Zero-hitch theme switch").
    struct SLook {
        std::array<std::array<float, 3>, 4> shades{};
        std::array<float, 3>                hold{};
        float                               glass = 0.85F;
        SMaterial                           material;
        std::array<float, 3>                accent{1, 1, 1};
        bool                                operator==(const SLook&) const = default;
    };
    // glass.glsl's CinemaTheme block, std140: the shades of the theme shown
    // [0, 4) and while it fades in those of the theme before it [4, 8); each
    // palette's hold; tooth, tooth_scale, tooth_stretch, tooth_order;
    // specular, gloss, rim, rim_width; the key light's direction, refract,
    // emission; the accent and glass; and how many palettes the glass
    // matches, whether the frost is read bilinear and how far the focus has
    // moved to the focused window's surface box from the one before it
    // (physical px, as Hyprland's topLeft and fullSize). Hyprland's shaders are
    // GLSL ES 3.00, which cannot name a block's binding, and bind none, so
    // every block of theirs reads binding 0: it is the theme's alone, and the
    // films' Windows block is at 1.
    struct SThemeBlock {
        std::array<std::array<float, 4>, 8> shades{};
        std::array<std::array<float, 4>, 2> holds{};
        std::array<float, 4>                tooth{}, shine{}, key{}, ink{}, modes{};
        std::array<std::array<float, 4>, 2> focus{};
        bool                                operator==(const SThemeBlock&) const = default;
    };
    static_assert(sizeof(SThemeBlock) == 17 * 16);
    constexpr GLuint THEME_BINDING = 0, WINDOWS_BINDING = 1;
    constexpr double CROSS_FADE    = 0.28; // seconds
    // The most windows a monitor's scene holds: the contract's Windows block
    // has room for 192 windows, four vec4s each (12288 bytes) + 4096 bytes of
    // 32x32 tiles = 16384 bytes (WebGL2's minimum UBO size).
    constexpr size_t WINDOWS_MAX = 192;
    // Fixed physics substep for stepField(): 1 step per 120 Hz frame, 2 per
    // 60 Hz frame, capped at 4 substeps per frame so wave equations stay CFL-stable.
    constexpr double FIELD_STEP  = 1.0 / 120.0;
    // The feed's snapshot: "CFD1", generation (u64), count and next position
    // (u32), little-endian like this machine, then the ring of characters.
    constexpr size_t FEED_RING   = 16384;
    constexpr size_t FEED_HEADER = 20;
    constexpr int    FEED_BUDGET = 8; // datagrams taken per wakeup, at most
    constexpr auto   FEED_STALE  = std::chrono::seconds(10);
    // Voice (specs/depth.md): "CVO1", loudness (f32, 0 to 1), speaking (u32).
    // A reading older than VOICE_STALE is silence: the feed or Voxtype stopped.
    constexpr size_t VOICE_SIZE  = 12;
    constexpr auto   VOICE_STALE = std::chrono::milliseconds(500);
    // The governor (SPEC.md, "The governor"): a film whose world moves on
    // its own is paced at rest, to PACED_RATE_AC on AC and PACED_RATE_BATTERY
    // on battery, in whole vblanks, from REST_AFTER after the desktop's last
    // change; on battery it is still after BATTERY_IDLE_SETTLE. A film with
    // no motion of its own is still at rest.
    constexpr double PACED_RATE_AC       = 60.0; // Hz
    constexpr double PACED_RATE_BATTERY  = 6.0;  // Hz
    constexpr auto   REST_AFTER          = std::chrono::milliseconds(250);
    // A field (stepField()) runs at full rate this long after the desktop's
    // last change, and then sleeps with the world: long enough for the
    // slowest field the films keep (0.996 a step, 120 steps a second) to
    // lose all but 1/255 of a window's imprint, so a world that stands still
    // never holds a field caught halfway.
    constexpr auto   FIELD_SETTLE        = std::chrono::milliseconds(11600);
    constexpr auto   BATTERY_IDLE_SETTLE = std::chrono::seconds(15);
    // How often we check for owed.sock while waiting for owed.service to start.
    constexpr auto   OWE_CHECK_EVERY = std::chrono::seconds(2);
    // How often the power supply is read, at most.
    constexpr auto   POWER_EVERY = std::chrono::seconds(5);
    // The watchdog: the backdrop's GPU time read back without waiting, from
    // TIMERS timer queries in flight; its median over the last MEDIAN_OF
    // frames as a share of the frame (BUDGET_AC, BUDGET_BATTERY); HOT_FRAMES
    // in a row over it step the backdrop down, and CALM_FRAMES in a row
    // under half of it (doubled for each step down so far, up to 16 times)
    // step it back up.
    constexpr size_t TIMERS = 4, MEDIAN_OF = 15;
    constexpr float  BUDGET_AC = 0.25F, BUDGET_BATTERY = 0.12F;
    constexpr int    HOT_FRAMES = 10, CALM_FRAMES = 120;
    // GL_EXT_disjoint_timer_query's names (GLES2/gl2ext.h).
    constexpr GLenum TIME_ELAPSED = 0x88BF, GPU_DISJOINT = 0x8FBB;
    // The lettering is 16 by 6 cells; anything larger than this is not an
    // atlas, and is refused from its header before it is decoded.
    constexpr uint32_t GLYPHS_MAX_WIDTH = 1024, GLYPHS_MAX_HEIGHT = 512;
    // How often the wallpaper's link is looked at, at most, so another
    // wallpaper (Super+Ctrl+Space) reaches the world without a theme switch.
    constexpr auto WALLPAPER_EVERY = std::chrono::milliseconds(200);

    const char* CONTRACT =
#include "contract.inc"
        ;

    // `area` is what is drawn, in logical px from the screen's top left
    // (origin, size): the whole screen for the backdrop, a window's band for
    // its frame. `proj` places it in the target, render modifiers included.
    const char* VERTEX = R"(#version 300 es
uniform mat3 proj;
uniform vec4 area;
in vec2 pos;
out vec2 v_px;
void main() {
    gl_Position = vec4(proj * vec3(pos, 1.0), 1.0);
    v_px = area.xy + pos * area.zw;
}
)";

    // The two things a film's shader can draw: the world, and (if it defines
    // frame()) each window's edge in it (main-backdrop.glsl, main-frame.glsl).
    const char* DITHER =
#include "dither.inc"
        ;
    const char* BACKDROP_MAIN =
#include "dither.inc"
#include "main-backdrop.inc"
        ;
    const char* FRAME_MAIN =
#include "main-frame.inc"
        ;
    const char* FIELD_MAIN =
#include "main-field.inc"
        ;
    const char* GLASS =
#include "glass.inc"
        ;
    const char* FROST =
#include "frost.inc"
        ;
    const char* SMALL_WORLD =
#include "small-world.inc"
        ;

    using Rect = std::array<float, 4>;

    // A window as the backdrop sees it: where it is drawn, how faded, how round,
    // how it moves and resizes, how far its spring lifts it toward the viewer,
    // its landing impact, and how deep in the stack it sits (0 on top).
    struct SShape {
        Rect                 rect{};
        float                alpha    = 1;
        float                rounding = 0;
        std::array<float, 2> velocity{};
        std::array<float, 2> sizeVelocity{};
        float                lift   = 0;
        float                impact = 0;
        float                depth  = 0;
        uint64_t             id     = 0; // the window's stable id, kept by its fadeout; 0 for none
        bool                 operator==(const SShape&) const = default;
    };

    // What the backdrop shows on one monitor, apart from its own motion.
    struct SScene {
        std::vector<SShape>  shapes;
        int                  focusedIndex = -1;
        Rect                 focus{};
        float                focusAlpha = 0; // how present the focus is (contract.glsl)
        // The glass's focus (SThemeBlock): the focused surface's box, the one
        // before it, and how far it has moved from that one.
        std::array<std::array<float, 4>, 2> glassFocus{EVERYWHERE, EVERYWHERE};
        float                               glassFocusAmount = 1;
        Rect                 reserved{};     // room the bar and other panels keep: top, right, bottom, left
        float                roundingPower = 2; // the windows' corner curve (decoration:rounding_power)
        std::array<float, 2> parallax{};     // workspace slide offset in logical px
        std::array<float, 4> cursor{};       // pointer (x, y, vx, vy) when theme reads cursor
        bool                 operator==(const SScene&) const = default;
    };

    // What the world shows besides the windows: what it answers (specs/depth.md,
    // part 3), whose text it reads and its own clock. A change here draws it
    // again, glass and all, whether or not its clock may run.
    struct SAnswer {
        uint64_t             impulses = 0; // the impulse ring's generation
        float                voice    = 0; // speech loudness, 0 to 1
        bool                 agents   = false; // the agents' text, not the theme's own
        float                time     = 0; // the world's clock (contract.glsl, `time`)
        float                dt       = 0; // seconds since previous world clock step
        bool                 operator==(const SAnswer&) const = default;
    };

#include "spring.hpp"

    // A closed window as its fadeout still needs it: its rounding, its id and
    // its decorations (decorations()), which its fadeout's box leaves out.
    struct SClosed {
        float       rounding = 0;
        uint64_t    id       = 0;
        SBoxExtents extents = {};
    };

    struct SImpulse {
        Vector2D                              at; // global logical px
        Clock::time_point start;
        float                                 strength = 1;
        int                                   kind     = 0;
        uint64_t                              window   = 0; // the stable id of the window it happened to, 0 for none
    };

    // What the plugin draws on a monitor of its own accord (governor()).
    enum class EMonitorState { Off, Still, Paced, Live };
    // How far the watchdog has stepped a monitor's backdrop down: at half
    // the rate, then the film drawn small and stretched (small-world.glsl),
    // then still. What the designer drew goes last: its motion slows before
    // its picture softens.
    enum eStep : int { STEP_FULL, STEP_HALF_RATE, STEP_SMALL, STEP_STILL };

    // A monitor's watchdog (judge()): its step, the frames in a row over and
    // under budget, how often it stepped down, and the last MEDIAN_OF GPU
    // times of its backdrop, in ms, and their median.
    struct SWatchdog {
        int                            step = STEP_FULL, hot = 0, calm = 0, strikes = 0;
        std::array<float, MEDIAN_OF>   times{};
        size_t                         count = 0, next = 0;
        float                          median = 0;
    };

    struct SMonitor {
        SWatchdog                             watchdog;
        SScene                                pending; // read for the frame being drawn
        SScene                                drawn;
        SAnswer                               answer; // read for the frame being drawn
        SAnswer                               answered;
        // What the focus decoration follows: the focused window, or, once it
        // has closed with nothing else focused here, its fadeout until that
        // has faded. A source is a window's stable id, which its fadeout
        // keeps; 0 is none. Any change of source eases from what was drawn.
        PHLWINDOWREF                          focusedWindow;
        WP<Desktop::IFadeout>                 focusFadeout;
        uint64_t                              source         = 0;
        Rect                                  focusFrom{};
        float                                 alphaFrom = 0;
        Clock::time_point focusMoved;
        uint64_t                              glassSource = 0;
        Clock::time_point                     glassMoved;
        bool                                  seen = false;
        // Whether the world changed since its coarse world was drawn here.
        bool                                  stale = true;
        // Whether the frame being drawn is one the plugin asked for, which
        // alone moves time while the world is paced; and the timer that asks
        // for the next paced frame (onPresented()), while it is armed.
        bool                                  asked = false, armed = false;
        wl_event_source*                      pace  = nullptr;
        Vector2D                              cursorAt{};
        std::array<float, 2>                  cursorVel{};
        Clock::time_point                     cursorSeen;
    };

    // One of the plugin's programs (the film's backdrop, frame, field, and
    // frost) and where its uniforms are; one a program lacks is -1.
#define UNIFORMS(X)                                                                                                                                               \
    X(proj) X(area) X(resolution) X(time) X(dt) X(parallax) X(cursor) X(accent) X(background) X(focused) X(reserved) X(roundingPower) X(windowCount) X(focusedIndex) X(focusAlpha) \
        X(feed) X(feedCount) X(feedPos) X(glyphs) X(impulses) X(impulseKinds) X(impulseWindows) X(impulseCount) X(voice) X(frameWindow) X(frameAlpha)              \
            X(frameBorder) X(drawnWorld) X(worldProj) X(spread) X(source) X(kernel) X(along) X(sigma) X(gaussRadius) X(gaussQ) X(wallpaper) X(wallpaperSize)      \
                X(field) X(fieldSize)
    struct SProgram {
        GLuint id = 0;
#define DECLARE(name) GLint name = -1;
        UNIFORMS(DECLARE)
    };

#include "frost.hpp"

    // A monitor's world as it was last drawn whole, kept until the world
    // changes, with the levels its frost is made through; `proj` places the
    // monitor in it, for the frames that read it (worldAt()). With it, the
    // agents' text it was drawn with
    // (the feed change, its count and next position), so a part of the
    // screen drawn again while the world stands still shows the text the
    // kept world does.
    struct SCoarse {
        SFrostPlan plan;
        // What the plan was made for: the frost's width and the monitor's
        // pixels (replan()).
        std::optional<std::pair<double, Vector2D>> planned;
        // A frost can be current only after its world was drawn.
        enum class EContents { Stale, World, Frost } contents = EContents::Stale;
        // A texture and its framebuffer for each of the plan's sizes (the
        // world first), and the framebuffers of the two levels the glass
        // reads (READ, then DEEP).
        std::vector<GLuint>   textures, fbos;
        std::array<GLuint, 2> frostFbos{};
        std::array<GLuint, 2> fieldTex{}, fieldFbo{};
        std::array<int, 2>    fieldSize{};
        int                   fieldCurrent = 0;
        // The world's time (SAnswer::time) the field has been stepped to: it
        // runs on the world's clock alone, so a frame drawn for a client's
        // damage, which the clock does not move, shows the field its
        // surroundings show.
        double                fieldTime = 0.0;
        // The film as the screen shows it, drawn small once the watchdog has
        // stepped it down, and its size.
        GLuint                smallTex = 0, smallFbo = 0;
        std::array<int, 2>    smallSize{};
        GLuint                feed = 0;
        Mat3x3                proj;
        uint64_t            feedUploaded = 0;
        uint32_t            feedCount = 0, feedPos = 0;
        // The glass's texture holding the frost, as its levels were made.
        WP<Render::ITexture>                 frosted;
        std::tuple<Vector2D, DRMFormat, int> frostedAs;
        // The watchdog's timer queries, a ring: which are in flight, and the
        // next to start.
        std::array<GLuint, TIMERS> timers{};
        std::array<bool, TIMERS>   timing{};
        size_t                     timer = 0;

        GLuint world() const {
            return textures.empty() ? 0 : textures[0];
        }
        // The framebuffer a step draws into.
        GLuint fbo(int to) const {
            return to < 0 ? frostFbos[READ - to] : fbos[to];
        }
    };

    // Clears Hyprland's cached GL program binding (m_currentProgram) and
    // unbinds any shader from the GL context. Hyprland's initShaders()
    // destroys the previous SPreparedShaders without clearing
    // m_currentProgram (Hyprland 0.57.2 src/render/OpenGL.cpp:988, 2418):
    // a deleted-while-bound program stays alive until SGuest switches away,
    // is then freed, and on NVIDIA its numeric ID is immediately reused for
    // the next compiled shader (e.g. passthru.frag). useShader() then sees
    // m_currentProgram == prog->program(), skips glUseProgram(), and the
    // shader's first proj upload lands on the wrong program while its C++
    // uniform cache locks the constant monitor matrix in—freezing scanout
    // forever while mirrorFB (surface.frag) keeps updating (issue #43).
    void clearProgram() {
        if (!g_pHyprOpenGL)
            return;
        g_pHyprOpenGL->makeEGLCurrent();
        const auto none = makeShared<CShader>();
        g_pHyprOpenGL->useShader(none);
        glUseProgram(0);
    }

    // A pass is a guest in Hyprland's GL context. Hyprland skips binding a
    // program or texture unit it believes is still current, so a pass holds
    // one of these from its first GL call to its last, uploads included, and
    // leaves all it changes as it found it: the program, the vertex array,
    // the textures on the films' units 4 to 8, the active unit and the
    // uniform buffer bindings (the films' Windows block's, at 1; the
    // theme's, at 0, is never moved).
    struct SGuest {
        GLint                program = 0, vao = 0, unit = 0, uniforms = 0, block = 0;
        std::array<GLint, 5> textures{};
        SGuest() {
            glGetIntegerv(GL_CURRENT_PROGRAM, &program);
            if (program) {
                GLint deleted = 0;
                glGetProgramiv(program, GL_DELETE_STATUS, &deleted);
                if (deleted) {
                    if (g_pHyprOpenGL) {
                        const auto none = makeShared<CShader>();
                        g_pHyprOpenGL->useShader(none);
                    }
                    glUseProgram(0);
                    program = 0;
                }
            }
            glGetIntegerv(GL_VERTEX_ARRAY_BINDING, &vao);
            glGetIntegerv(GL_ACTIVE_TEXTURE, &unit);
            glGetIntegerv(GL_UNIFORM_BUFFER_BINDING, &uniforms);
            glGetIntegeri_v(GL_UNIFORM_BUFFER_BINDING, WINDOWS_BINDING, &block);
            for (int i = 0; i < int(textures.size()); i++) {
                glActiveTexture(GL_TEXTURE4 + i);
                glGetIntegerv(GL_TEXTURE_BINDING_2D, &textures[i]);
            }
        }
        ~SGuest() {
            glBindVertexArray(vao);
            glUseProgram(program);
            glBindBufferBase(GL_UNIFORM_BUFFER, WINDOWS_BINDING, block);
            glBindBuffer(GL_UNIFORM_BUFFER, uniforms);
            for (int i = 0; i < int(textures.size()); i++) {
                glActiveTexture(GL_TEXTURE4 + i);
                glBindTexture(GL_TEXTURE_2D, textures[i]);
            }
            glActiveTexture(unit);
        }
    };

    // The glass's texture given back to Hyprland: its level 0 read again.
    void unfrost(SCoarse& coarse) {
        if (const auto frosted = coarse.frosted.lock()) {
            const SGuest guest;
            glActiveTexture(GL_TEXTURE4);
            glBindTexture(GL_TEXTURE_2D, frosted->m_texID);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAX_LEVEL, 1000);
            glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_MIN_LOD, -1000.F);
            glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_MAX_LOD, 1000.F);
            frosted->minFilter = GL_LINEAR;
            frosted->setTexParameter(GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        }
        coarse.frosted.reset();
        coarse.frostedAs = {};
        if (coarse.contents == SCoarse::EContents::Frost)
            coarse.contents = SCoarse::EContents::World;
    }

    // Its world and levels deleted, for a new plan's.
    void forgetLevels(SCoarse& coarse) {
        unfrost(coarse);
        glDeleteTextures(coarse.textures.size(), coarse.textures.data());
        glDeleteFramebuffers(coarse.fbos.size(), coarse.fbos.data());
        glDeleteFramebuffers(coarse.frostFbos.size(), coarse.frostFbos.data());
        coarse.textures.clear();
        coarse.fbos.clear();
        coarse.frostFbos = {};
    }

    // Its GL objects deleted, and the glass's texture given back to Hyprland.
    void forget(SCoarse coarse) {
        forgetLevels(coarse);
        if (coarse.feed)
            glDeleteTextures(1, &coarse.feed);
        if (coarse.fieldTex[0])
            glDeleteTextures(2, coarse.fieldTex.data());
        if (coarse.fieldFbo[0])
            glDeleteFramebuffers(2, coarse.fieldFbo.data());
        if (coarse.smallTex) {
            glDeleteTextures(1, &coarse.smallTex);
            glDeleteFramebuffers(1, &coarse.smallFbo);
        }
        if (coarse.timers[0])
            glDeleteQueries(TIMERS, coarse.timers.data());
    }

    // The windows' uniform block as contract.glsl's Windows lays it out.
    struct SWindowsBlock {
        std::array<float, WINDOWS_MAX * 16> shapes{};
        std::array<uint32_t, 32 * 32>       tiles{};
    };
    // The impulses as the film's programs read them.
    struct SImpulseUniforms {
        std::array<float, 4 * IMPULSES> impulses{};
        std::array<int, IMPULSES>       kinds{}, windows{};
        int                             count = 0;
    };

    // What the film's programs draw with: the unit square, the windows'
    // uniform buffer, filled once a frame by the backdrop and read by every
    // frame after it, and the lettering.
    struct SGpu {
        GLuint   vao = 0, vbo = 0, windows = 0, glyphs = 0;
        bool     glyphsUploaded = false;
        SProgram backdrop, frame, field;
        std::unordered_map<MONITORID, SCoarse> coarse;
        // What the windows' buffer and the programs' impulses hold now, so a
        // frame that would upload the same skips it. One buffer serves every
        // monitor in turn, so this is what was uploaded last, not a
        // monitor's.
        std::optional<SWindowsBlock>    windowsUploaded;
        std::optional<SImpulseUniforms> impulsesUploaded;
    };

    struct SState {
        HANDLE                                  handle = nullptr;
        std::string                             source; // the theme's shader, empty when it has none
        std::string                             frameSource;
        std::optional<std::string>              pendingFrame;
        std::optional<std::string>              refused; // the theme and contract last refused, said once
        std::array<float, 3>                    accent{1, 1, 1}, muted{1, 1, 1};
        // The colours the theme paints backgrounds in, as SHADES names them:
        // these turn to glass, the background keeping `glass` of itself
        // (colors.toml's, 0.85 without one) and the others as glass.glsl
        // layers them.
        std::array<std::optional<std::array<float, 3>>, SHADES.size()> shades;
        float                                   glass = 0.85F;
        SMaterial                               material; // the panes' surface (the theme's settings, materials.hpp)
        uint64_t                                generation = 1;
        uint64_t                                compiled   = 0;
        bool                                    framed      = false; // the film's shader defines frame()
        bool                                    hasField    = false; // the film's shader defines stepField()
        bool                                    usesWorldAt = false; // the film's shader reads worldAt()
        bool                                    usesCursor  = false; // the film's shader reads cursor
        bool                                    restMoves   = true;  // whether shader has unconditional time motion
        std::optional<double>                   restRateOverride;    // optional colors.toml rest_fps override
        float                                   reach       = INFINITY; // colors.toml's, in px (contract.glsl, REACH)
        SGpu                                    gpu;
        // The programs no film changes, linked once a session: the frost's
        // four kernels and the small world.
        std::array<SProgram, 4>                 frost;
        SProgram                                smallWorld;
        // The glass's look (SLook): the theme's, the one it fades from and
        // when the fade began (none once it has landed); the CinemaTheme
        // block's buffer and what it holds; how many times the glass was
        // loaded with Hyprland's reloadShaders.
        SLook                                   look, lookFrom;
        Clock::time_point                       fadeStart;
        GLuint                                  themeBuffer = 0;
        std::optional<SThemeBlock>              themeUploaded;
        uint64_t                                glassLoads = 0;
        std::string                             directory;
        uint64_t                                engineGeneration = 0;
        std::string                             glassShader;  // the surface shader in use, empty for Hyprland's own
        std::string                             glassVertex;  // the paired vertex shader in use
        WP<SPreparedShaders>                    glassShaders; // live weak handle to Hyprland's bundle when our pair was loaded
        wl_event_source*                        settling = nullptr; // a settle() waiting for the loop
        // The world's clock (advance()): seconds of its own motion, wrapping
        // hourly, and when it last ran on (none once the world stood still
        // everywhere).
        double                                  time   = 0;
        float                                   lastDt = 0;
        Clock::time_point                       clocked;
        std::unordered_map<MONITORID, SMonitor> monitors;
        // When some monitor's scene last changed, and the power supply as last
        // read (onBattery()), for the governor.
        Clock::time_point                       changed;
        Clock::time_point                       powerRead;
        bool                                    battery = false;
        std::unordered_map<uint64_t, SMotion>   motion; // each window's, by stable id
        std::deque<SImpulse>                    impulses;
        uint64_t                                impulseGeneration = 0;
        // Voxtype's loudness, as the feed last sent it.
        float                                   voice = 0;
        Clock::time_point   voiceReceived;
        // Hyprland keeps a closed window's rounding inside its fadeout, out of
        // reach, and forgets which window it was, so the plugin keeps both
        // beside: each window fadeout's rounding and stable id from the moment
        // it is made until Hyprland lets it go (the config's rounding and no
        // id for one already running when the plugin loaded).
        std::unordered_map<const void*, SClosed> closed;
        // The window whose fadeout comes next, held until its radius is read:
        // a client can destroy it in the same call that closes it, and
        // rounding() reads only its rules and the config.
        PHLWINDOW                               closing;
        // Whether this plugin paused owe-render (Omarchy Wallpaper Engine)
        // because an opaque film backdrop covers owe-background, so we resume
        // it cleanly when leaving a film theme and never override a user pause.
        bool              owePausedByUs = false;
        bool              oweSettled    = false;
        Clock::time_point oweChecked;
        // The feed, and when any valid snapshot last came, which says it is
        // alive. The socket's path belongs to whichever Hyprland holds
        // feed.lock.
        int                                     feedFd     = -1, feedLock = -1;
        std::string                             feedPath;
        wl_event_source*                        feedSource = nullptr;
        // When what the feed last said runs out with no datagram to say so,
        // and what it said as last heard: voice and whether the agents' text
        // is read (heard()).
        wl_event_source*                        stale = nullptr;
        std::pair<float, bool>                  heard{0.F, false};
        Clock::time_point   feedReceived;
        // What the text reads (contract.glsl, `feed`), counted by changes: the
        // agents' newest text while the feed is alive and has some
        // (`agents`), else the theme's own words (`own`, ownWords()).
        std::vector<uint8_t>                    feedRing = std::vector<uint8_t>(FEED_RING, ' '), own = feedRing;
        uint32_t                                feedCount = 0, feedPos = 0, ownCount = 0;
        uint64_t                                feedChanges = 0;
        bool                                    agents = false;
        // The theme's lettering (glyphs.png) as coverage, one byte a pixel,
        // and the file it was decoded from, so an unchanged one is not
        // decoded again on every config reload.
        std::vector<uint8_t>                    glyphPixels;
        int                                     glyphWidth = 0, glyphHeight = 0;
        std::string                             glyphStamp;
        // The wallpaper (contract.glsl, `wallpaper`), readWallpaper()'s: its
        // size, 0 by 0 for none; its pixels as RGBA until they are uploaded
        // to its texture, which outlives the film's programs; the file it was
        // decoded from, and the link and theme as last looked at.
        int                                     wallpaperWidth = 0, wallpaperHeight = 0;
        std::vector<uint8_t>                    wallpaperPixels;
        GLuint                                  wallpaper = 0;
        std::string                             wallpaperStamp, wallpaperSeen;
        std::string                             shaderPath, shaderStamp;
        // The theme's shaders after a wallpaper's own, in the order they win
        // (filmShaders()); none for a theme that is no film.
        std::vector<std::string>                films;
        Clock::time_point                       wallpaperChecked;
    };

    UP<SState> g;

    void        settle();
    void        redraw(PHLMONITOR monitor, bool whole = true);
    void        ownWords();
    bool        answering();
    bool        glassAttached();
    SLook       lookOf();
    void        lookAt(const SLook& look, bool instant = false);
    EMonitorState governor(const PHLMONITOR& monitor, Clock::time_point now);
    bool          onBattery(Clock::time_point now);
    SBoxExtents decorations(const PHLWINDOW& w);
    std::string contractOf(std::string_view line);

    // Something the user must act on, said in red.
    void warn(const std::string& text) {
        HyprlandAPI::addNotification(g->handle, "[backdrop] " + text, CHyprColor{1.0, 0.2, 0.2, 1.0}, 15000);
    }

#include "materials.hpp"
#include "glass.hpp"
#include "theme.hpp"
#include "feed.hpp"

    GLuint compileStage(GLenum stage, const std::string& source, std::string& log) {
        const GLuint shader = glCreateShader(stage);
        const char*  text   = source.c_str();
        glShaderSource(shader, 1, &text, nullptr);
        glCompileShader(shader);
        GLint ok = 0;
        glGetShaderiv(shader, GL_COMPILE_STATUS, &ok);
        if (!ok) {
            std::array<char, 2048> buffer{};
            glGetShaderInfoLog(shader, buffer.size(), nullptr, buffer.data());
            log = buffer.data();
            glDeleteShader(shader);
            return 0;
        }
        return shader;
    }

    // The film's programs and what they draw with, deleted for the next
    // film's; the engine's own programs stay.
    void deleteProgram() {
        auto& gpu = g->gpu;
        for (const auto program : {gpu.backdrop.id, gpu.frame.id, gpu.field.id})
            if (program)
                glDeleteProgram(program);
        for (const auto buffer : {gpu.vbo, gpu.windows})
            if (buffer)
                glDeleteBuffers(1, &buffer);
        if (gpu.vao)
            glDeleteVertexArrays(1, &gpu.vao);
        if (gpu.glyphs)
            glDeleteTextures(1, &gpu.glyphs);
        for (const auto& [id, coarse] : gpu.coarse)
            forget(coarse);
        gpu = {};
        // Hyprland blurs the glass itself again until a backdrop makes it.
        for (const auto& monitor : State::monitorState()->monitors())
            redraw(monitor);
    }

    // Compiles and links one of the programs from its fragment shader. A
    // failure is reported once and leaves `p` empty.
    bool link(SProgram& p, const std::string& fragment, const char* what) {
        std::string  log;
        const GLuint vert = compileStage(GL_VERTEX_SHADER, VERTEX, log);
        const GLuint frag = vert ? compileStage(GL_FRAGMENT_SHADER, fragment, log) : 0;
        if (!vert || !frag) {
            if (vert)
                glDeleteShader(vert);
            warn(std::format("{} does not compile: {}", what, log));
            return false;
        }
        p.id = glCreateProgram();
        glAttachShader(p.id, vert);
        glAttachShader(p.id, frag);
        glBindAttribLocation(p.id, 0, "pos");
        glLinkProgram(p.id);
        glDeleteShader(vert);
        glDeleteShader(frag);
        GLint ok = 0;
        glGetProgramiv(p.id, GL_LINK_STATUS, &ok);
        if (!ok) {
            warn(std::format("{} does not link", what));
            glDeleteProgram(p.id);
            p = {};
            return false;
        }
#define FIND(name) p.name = glGetUniformLocation(p.id, #name);
        UNIFORMS(FIND)
        if (const GLuint block = glGetUniformBlockIndex(p.id, "Windows"); block != GL_INVALID_INDEX)
            glUniformBlockBinding(p.id, block, WINDOWS_BINDING);
        return true;
    }

    // The engine's own programs, linked once a session: the frost's kernels
    // and the small world. Whether they are.
    bool enginePrograms() {
        if (g->smallWorld.id)
            return true;
        const std::string_view frostSrc{FROST};
        const auto             frostBody = frostSrc.find('\n');
        for (int k = 0; k < int(g->frost.size()); k++) {
            const auto specialized = std::format("{}\n#define FROST_KERNEL {}\n#define FROST_HOISTED\n{}",
                                                 frostSrc.substr(0, frostBody), k, frostSrc.substr(frostBody + 1));
            if (!g->frost[k].id && !link(g->frost[k], specialized, "the frost"))
                return false;
        }
        if (!link(g->smallWorld, SMALL_WORLD, "the small world"))
            return false;
        const SGuest               guest;
        const std::array<float, 9> unitProj{2, 0, -1, 0, 2, -1, 0, 0, 1};
        for (const auto& f : g->frost) {
            glUseProgram(f.id);
            glUniform1i(f.source, 4);
            glUniformMatrix3fv(f.proj, 1, GL_TRUE, unitProj.data());
        }
        glUseProgram(g->smallWorld.id);
        glUniform1i(g->smallWorld.drawnWorld, 4);
        return true;
    }

    // A standalone frame sees only the public contract and its own helpers.
    bool filmProgram(SProgram& p, const std::string& source, const char* main, const char* what) {
        if (!link(p, std::string(CONTRACT) + "\n#line 1\n" + source + "\n" + main, what))
            return false;
        const SGuest guest;
        glUseProgram(p.id);
        glUniform1i(p.drawnWorld, 4);
        glUniform1i(p.glyphs, 5);
        glUniform1i(p.feed, 6);
        glUniform1i(p.wallpaper, 7);
        glUniform1i(p.field, 8);
        glUniform3fv(p.accent, 1, g->accent.data());
        glUniform3fv(p.background, 1, g->shades[0].value_or(std::array<float, 3>{}).data());
        return true;
    }

    // A live edit touches only the frame, keeping the simulation and clock.
    void updateFrame() {
        if (!g->pendingFrame)
            return;
        auto frame = std::move(*g->pendingFrame);
        g->pendingFrame.reset();
        SProgram next;
        shaderInputs(frame);
        if (g->framed && !filmProgram(next, frame.empty() ? g->source : frame, FRAME_MAIN, frame.empty() ? "the theme's frame()" : "frame.glsl")) {
            shaderInputs(g->frameSource);
            return;
        }
        if (g->gpu.frame.id)
            glDeleteProgram(g->gpu.frame.id);
        g->gpu.frame = next;
        g->gpu.impulsesUploaded.reset();
        g->frameSource = std::move(frame);
    }

    // Builds the film's programs once per theme read; called with the render
    // context current. A backdrop that does not compile leaves the plugin
    // idle until the theme is read again. If the separate frame fails on
    // first load, try the film's own frame. Live edits keep the last good one.
    bool program() {
        if (g->compiled == g->generation) {
            if (g->gpu.backdrop.id)
                updateFrame();
            return g->gpu.backdrop.id != 0;
        }
        g->compiled = g->generation;
        deleteProgram();
        for (auto& [id, state] : g->monitors)
            state.watchdog = {};
        if (g->source.empty() || !enginePrograms() || !filmProgram(g->gpu.backdrop, g->source, BACKDROP_MAIN, std::filesystem::path(g->shaderPath).filename().c_str()))
            return false;
        updateFrame();
        if (g->framed && !g->gpu.frame.id)
            filmProgram(g->gpu.frame, g->source, FRAME_MAIN, "the theme's frame()");
        if (g->hasField)
            filmProgram(g->gpu.field, g->source, FIELD_MAIN, "the theme's stepField()");

        auto& gpu = g->gpu;
        GLint vao = 0, buffer = 0;
        glGetIntegerv(GL_VERTEX_ARRAY_BINDING, &vao);
        glGetIntegerv(GL_ARRAY_BUFFER_BINDING, &buffer);
        // The unit square, as Hyprland's own quads are drawn.
        const std::array<float, 8> quad = {1, 0, 0, 0, 1, 1, 0, 1};
        glGenVertexArrays(1, &gpu.vao);
        glBindVertexArray(gpu.vao);
        glGenBuffers(1, &gpu.vbo);
        glBindBuffer(GL_ARRAY_BUFFER, gpu.vbo);
        glBufferData(GL_ARRAY_BUFFER, sizeof(quad), quad.data(), GL_STATIC_DRAW);
        glEnableVertexAttribArray(0);
        glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 0, nullptr);
        glBindVertexArray(vao);
        glBindBuffer(GL_ARRAY_BUFFER, buffer);

        glGenBuffers(1, &gpu.windows);
        glGenTextures(1, &gpu.glyphs);
        return true;
    }

    float easeOut(float t) {
        return 1.F - std::pow(1.F - t, 3.F);
    }

    // Something happened at `at`: every film answers it its own way. The
    // monitor it happened on draws again now; its age rides the backdrop's
    // own frames after that.
    bool covered(PHLMONITOR monitor);

    // Whether the world can be seen on this monitor: a theme with a
    // backdrop, the session unlocked, and the monitor awake and not showing a
    // fullscreen window. Where it cannot, the monitor is Off (governor()).
    bool seen(const PHLMONITOR& monitor) {
        return g && !g->source.empty() && !g_pSessionLockManager->isSessionLocked() && monitor->m_enabled && monitor->m_dpmsStatus && !covered(monitor);
    }

    // Whether the world moves on this monitor now: seen, with animations on
    // (Hyprland's animations:enabled is the one authority). Time stands still
    // while it moves on no monitor.
    bool moves(const PHLMONITOR& monitor) {
        static auto ANIMATIONS = CConfigValue<Config::INTEGER>("animations:enabled");
        return *ANIMATIONS && seen(monitor);
    }

    // Whether the world answers the desktop now, read at the moment it is
    // asked: the world moving on some monitor. Nothing is collected while it
    // does not.
    bool answering() {
        return g && std::ranges::any_of(State::monitorState()->monitors(), moves);
    }

    // Lets go of everything pending: impulses and the last voice reading.
    void letGo() {
        if (!g)
            return;
        if (!g->impulses.empty())
            g->impulseGeneration++;
        g->impulses.clear();
        g->voice = 0;
    }

    void addImpulse(const Vector2D& at, float strength, int kind, const PHLWINDOW& window) {
        if (!answering())
            return;
        const auto now = Clock::now();
        g->changed     = now;
        g->impulses.push_back(
            {.at = at, .start = now, .strength = strength, .kind = kind, .window = window ? window->metadata().stableID() : 0});
        if (g->impulses.size() > IMPULSES)
            g->impulses.pop_front();
        g->impulseGeneration++;
        if (const auto monitor = State::monitorState()->query().vec(at).run())
            redraw(monitor, false);
    }

    // A window's middle, where it is or where it is going, for the impulses it
    // makes; only for a window on a workspace being shown.
    void windowImpulse(const PHLWINDOW& w, Desktop::View::IGeometric::eGeometricValueType state, float strength, int kind) {
        if (!w || !w->m_workspace || !w->m_workspace->visible())
            return;
        addImpulse(w->position(state) + w->size(state) / 2.0, strength, kind, w);
    }

    bool isWindowFadeout(const SP<Desktop::IFadeout>& fadeout) {
        const auto plane = fadeout->plane();
        return plane == Desktop::FADEOUT_PLANE_WINDOW_TILED || plane == Desktop::FADEOUT_PLANE_WINDOW_FLOATING || plane == Desktop::FADEOUT_PLANE_WINDOW_OVER_FULLSCREEN;
    }

    // Hyprland emits window.close, then makes that window's fadeout in the
    // same call (Hyprland 0.57.0 src/desktop/view/window/Window.cpp:1623,
    // 1744), so the window fadeouts that appear after a close event belong to
    // the window it named. The radius is read here, once the fadeout exists, because in
    // between Hyprland may take the window out of fullscreen and apply its
    // rules again, as the fadeout's own copy sees. Run at each close event and
    // before reading a scene; forgets fadeouts Hyprland has let go.
    void claimFadeouts() {
        static auto ROUNDING = CConfigValue<Config::INTEGER>("decoration:rounding");
        const auto& fadeouts = Desktop::fadingOutState()->fadeouts();
        for (const auto& fadeout : fadeouts) {
            if (!isWindowFadeout(fadeout))
                continue;
            if (const auto [entry, fresh] = g->closed.try_emplace(fadeout.get(), SClosed{float(*ROUNDING)}); fresh && g->closing) {
                entry->second = {g->closing->presentation().rounding(), g->closing->metadata().stableID(), decorations(g->closing)};
                for (auto& [id, state] : g->monitors)
                    if (state.focusedWindow.lock() == g->closing)
                        state.focusFadeout = fadeout;
            }
        }
        g->closing.reset();
        std::erase_if(g->closed, [&](const auto& entry) { return std::ranges::none_of(fadeouts, [&](const auto& f) { return f.get() == entry.first; }); });
    }

    // Whether Hyprland, drawing window w with `drawn` in `ctx`, covers what is
    // under it opaque, its own pixels plus the frost under the rest. A film
    // session blends the frost in the window's own shader
    // (render:use_shader_blur_blend, which film.lua sets and the glass runs
    // in), where every pixel of a blurred surface comes out opaque, its colour
    // and alpha plus the frost under the rest, whatever its opacity or fade
    // (0.57.0 surface.frag, OpenGL.cpp:1488). What is left is whether
    // renderWindow draws w that way over all of its rect: blurred at all (not
    // in a snapshot, Renderer.cpp:663) with its plain blur (variant 0;
    // another may blur live or move on its own), not transformed, not
    // proportional, the client's visible region, if any, all of it, and a
    // surface smaller than its window not fading: renderWindow puts a frost of
    // its own under one, faded with the window (Renderer.cpp:740).
    bool wholeSurface(const PHLWINDOW& w) {
        const auto surface = w->wlSurface();
        return surface && surface->resource() &&
            (surface->m_visibleRegion.empty() || CRegion(CBox{{}, surface->resource()->m_current.bufferSize}).subtract(surface->m_visibleRegion).empty());
    }

    bool frostedSurface(const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn) {
        static auto BLEND        = CConfigValue<Config::INTEGER>("render:use_shader_blur_blend");
        static auto VARIANT      = CConfigValue<Config::INTEGER>("decoration:blur:variant");
        static auto PROPORTIONAL = CConfigValue<Config::INTEGER>("decoration:blur:proportional");
        const auto  surface      = w->wlSurface();
        const bool  small        = surface && surface->small() && !surface->m_fillIgnoreSmall;
        return *BLEND && *VARIANT == 0 && !*PROPORTIONAL && w->shouldBlur(drawn) && !w->effects().hasActiveTransformers() && wholeSurface(w) &&
            (!small || drawn.fadeAlpha >= 1.F);
    }

    bool frosted(Render::CRenderContext& ctx, const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn) {
        return !ctx.m_renderingSnapshot && frostedSurface(w, drawn);
    }

    bool solidOpaqueSurface(const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn) {
        return !w->shouldBlur(drawn) && !w->effects().hasActiveTransformers() && wholeSurface(w) &&
            drawn.alpha >= 1.F && drawn.fadeAlpha >= 1.F && w->presentation().opaque(drawn);
    }

    bool solidOpaque(Render::CRenderContext& ctx, const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn) {
        return !ctx.m_renderingSnapshot && solidOpaqueSurface(w, drawn);
    }

    // Where renderWindow draws w's surface on `monitor` with the presentation
    // it draws with (workspace slides and the floating offset included): its
    // top left and size, logical px. What the surface covers opaque.
    std::pair<Vector2D, Vector2D> surfaceBox(const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn, const PHLMONITOR& monitor) {
        return {w->position(GEOMETRIC_CURRENT) + drawn.workspaceOffset + drawn.floatingOffset - monitor->m_position,
                w->size(GEOMETRIC_CURRENT)};
    }

    // What a window's decorations add to its surface inside its border, as
    // Hyprland reserves room for them (a titlebar plugin's bar, above it),
    // logical px: the border reserves its own width on every side, which
    // the frame already draws round.
    SBoxExtents decorations(const PHLWINDOW& w) {
        const auto   reserved = w->getFullWindowReservedArea();
        const double border   = w->presentation().borderSize();
        const auto   inside   = [&](const Vector2D& v) { return Vector2D{std::max(v.x - border, 0.0), std::max(v.y - border, 0.0)}; };
        return {inside(reserved.topLeft), inside(reserved.bottomRight)};
    }

    // The window as the film sees it: its surface and decorations, the
    // whole pane a frame wraps and a shadow falls from.
    std::pair<Vector2D, Vector2D> drawnBox(const PHLWINDOW& w, const Render::SWindowRenderPresentation& drawn, const PHLMONITOR& monitor) {
        const auto [position, size] = surfaceBox(w, drawn, monitor);
        const auto extents          = decorations(w);
        return {position - extents.topLeft, size + extents.topLeft + extents.bottomRight};
    }

    // The windows Hyprland draws on this monitor in this frame, and those
    // fading out after closing, where they are drawn, the first WINDOWS_MAX
    // of them; and where attention is: read into the monitor's pending
    // scene, whose storage every frame reuses.
    void readScene(PHLMONITOR monitor, SMonitor& state) {
        const auto now   = Clock::now();
        SScene&    scene = state.pending;
        scene.shapes.clear();
        scene.focusedIndex = -1;
        const auto focused = Desktop::focusState()->window();
        PHLWINDOW  focusedHere;
        auto       glassFocus = EVERYWHERE;
        // Each shape's place in the order Hyprland draws it, lowest first
        // (Hyprland 0.57.0 src/render/Renderer.cpp:354-575, 1294-1330): the
        // normal workspace, then each special one in workspace-list order,
        // then pinned windows. Within a workspace: its tiled windows (the
        // focused one last), its tiled fadeouts, its floating windows, its
        // floating fadeouts; and with a fullscreen window, after those the
        // fullscreen window, the windows allowed over it, and the fadeouts
        // over it.
        enum ePass : int { TILED, TILED_FADEOUTS, FLOATING, FLOATING_FADEOUTS, FULLSCREEN, OVER_FULLSCREEN, OVER_FULLSCREEN_FADEOUTS };
        static std::vector<double> stacking;
        static std::vector<size_t> rank;
        stacking.clear();
        const auto          drawOrder = [](const PHLWORKSPACE& workspace, int pass, double order) {
            int place = 0;
            if (workspace && workspace->type() == Workspace::eWorkspaceType::SPECIAL) {
                place = 1;
                for (const auto& other : State::Workspace::state()->workspaces()) {
                    if (other.lock() == workspace)
                        break;
                    place++;
                }
            }
            return place * 1e7 + pass * 1e6 + order;
        };
        double              order = 0;

        for (const auto& w : Desktop::windowState()->windows()) {
            order++;
            if (scene.shapes.size() == WINDOWS_MAX)
                break;
            if (!w->mapped() || w->isHidden() || !w->m_workspace || !g_pHyprRenderer->shouldRenderWindow(w, monitor))
                continue;
            // Where and how faded renderWindow draws it, from the presentation
            // it draws with, so the shape moves and fades with the window
            // through workspace slides, closing, fullscreen and layout changes.
            const auto drawn = w->presentation().renderPresentation();
            if (!drawn.alphaVisible)
                continue;
            // Its pass, as Hyprland chooses it; a floating window fading out
            // under a fullscreen one is drawn in none (pinned windows are
            // drawn in their own pass, whatever is fullscreen).
            const bool pinned     = (w->m_state & Desktop::View::WINDOW_STATE_PINNED) && w->isFloating();
            int        pass       = w->isFloating() ? FLOATING : TILED;
            const bool fullscreen = !pinned && Fullscreen::controller()->hasFullscreen(w->m_workspace);
            if (fullscreen && Fullscreen::controller()->isFullscreen(w))
                pass = FULLSCREEN;
            else if (fullscreen && w->isFloating()) {
                if (!w->shouldRenderOverFullscreen())
                    continue;
                pass = OVER_FULLSCREEN;
            }
            const auto [position, size] = drawnBox(w, drawn, monitor);
            if (w == focused) {
                scene.focusedIndex   = scene.shapes.size();
                focusedHere          = w;
                const auto [at, box] = surfaceBox(w, drawn, monitor);
                const auto onScreen  = CBox{at, box}.scale(monitor->m_scale).round();
                glassFocus           = {float(onScreen.x), float(onScreen.y), float(onScreen.w), float(onScreen.h)};
            }
            auto& motion = g->motion[w->metadata().stableID()];
            if (stepMotion(motion, position + monitor->m_position, size, w == focused, now))
                addImpulse(position + monitor->m_position + size / 2.0, std::clamp(float(std::hypot(motion.velocity[0], motion.velocity[1]) / 3000.0), 0.25F, 1.F),
                           IMPULSE_LAND, w);
            scene.shapes.push_back({{float(position.x), float(position.y), float(size.x), float(size.y)}, drawn.fadeAlpha, w->presentation().rounding(), motion.velocity,
                                    motion.sizeVelocity, motion.lift.value, motion.impact.value, 0.F, w->metadata().stableID()});
            if (pinned) {
                stacking.push_back(1e9 + order);
                continue;
            }
            stacking.push_back(drawOrder(w->m_workspace, pass, order + (pass == TILED && w == focused ? 1e5 : 0)));
        }

        // Closed windows fading out, on the workspaces Hyprland draws them on:
        // the active one and every special workspace still visible, even one
        // being dismissed (Hyprland 0.57.0 src/render/Renderer.cpp:1300, 3598).
        claimFadeouts();
        for (const auto& fadeout : Desktop::fadingOutState()->fadeouts()) {
            const auto workspace = fadeout->workspace().lock();
            if (scene.shapes.size() == WINDOWS_MAX)
                break;
            if (fadeout->monitor() != monitor || !isWindowFadeout(fadeout) ||
                (workspace && workspace != monitor->m_activeWorkspace && !(workspace->type() == Workspace::eWorkspaceType::SPECIAL && workspace->m_alpha->value() > 0.F)))
                continue;
            const auto window   = g->closed[fadeout.get()];
            const auto position = fadeout->position(GEOMETRIC_CURRENT) - monitor->m_position - window.extents.topLeft;
            const auto size     = fadeout->size(GEOMETRIC_CURRENT) + window.extents.topLeft + window.extents.bottomRight;
            if (!focusedHere && fadeout == state.focusFadeout.lock())
                scene.focusedIndex = scene.shapes.size();
            scene.shapes.push_back({{float(position.x), float(position.y), float(size.x), float(size.y)}, fadeout->alpha(), window.rounding, {}, {}, 0, 0, 0, window.id});
            const auto plane = fadeout->plane();
            stacking.push_back(drawOrder(workspace,
                                         plane == Desktop::FADEOUT_PLANE_WINDOW_TILED            ? TILED_FADEOUTS :
                                             plane == Desktop::FADEOUT_PLANE_WINDOW_FLOATING ? FLOATING_FADEOUTS :
                                                                                               OVER_FULLSCREEN_FADEOUTS,
                                         fadeout->zIndex()));
        }
        // Depth, 0 on top.
        rank.resize(stacking.size());
        std::iota(rank.begin(), rank.end(), 0);
        std::ranges::sort(rank, {}, [&](size_t k) { return stacking[k]; });
        for (size_t k = 0; k < rank.size(); k++)
            scene.shapes[rank[k]].depth = float(rank.size() - 1 - k);

        if (focusedHere || scene.focusedIndex < 0)
            state.focusFadeout.reset(); // a new focus, or the fadeout is over
        const uint64_t source = scene.focusedIndex >= 0 ? scene.shapes[scene.focusedIndex].id : 0;
        state.focusedWindow   = focusedHere;

        const Rect middle = {float(monitor->m_size.x * 0.3), float(monitor->m_size.y * 0.3), float(monitor->m_size.x * 0.4), float(monitor->m_size.y * 0.4)};
        const Rect target = scene.focusedIndex < 0 ? middle : scene.shapes[scene.focusedIndex].rect;

        // Focus moving to another window eases across; a focused window that
        // moves is followed exactly. Its presence is the window's own opacity,
        // fading with it after it closes; with nothing focused here (focus on
        // another screen, or the last window gone) it eases away.
        if (!state.seen) {
            state.seen       = true;
            state.focusFrom  = target;
            state.focusMoved = now - std::chrono::seconds(1);
        } else if (source != state.source) {
            state.focusFrom  = state.drawn.focus;
            state.alphaFrom  = state.drawn.focusAlpha;
            state.focusMoved = now;
        }
        state.source = source;

        const float k = easeOut(std::min(1.F, float(seconds(now - state.focusMoved) / FOCUS_EASE)));
        for (size_t i = 0; i < 4; i++)
            scene.focus[i] = state.focusFrom[i] + (target[i] - state.focusFrom[i]) * k;
        scene.focusAlpha = scene.focusedIndex >= 0 ? scene.shapes[scene.focusedIndex].alpha : state.alphaFrom * (1.F - k);
        if (const uint64_t lit = focusedHere ? focusedHere->metadata().stableID() : 0; lit != state.glassSource) {
            scene.glassFocus[1] = state.drawn.glassFocus[0];
            state.glassSource   = lit;
            state.glassMoved    = now;
        }
        static auto ANIMATIONS = CConfigValue<Config::INTEGER>("animations:enabled");
        scene.glassFocus[0]    = glassFocus;
        scene.glassFocusAmount = *ANIMATIONS ? easeOut(std::min(1.F, float(seconds(now - state.glassMoved) / FOCUS_GLASS))) : 1.F;
        const auto& area = monitor->m_reservedArea;
        scene.reserved   = {float(area.top()), float(area.right()), float(area.bottom()), float(area.left())};
        static auto ROUNDING_POWER = CConfigValue<Config::FLOAT>("decoration:rounding_power");
        scene.roundingPower        = std::clamp(float(*ROUNDING_POWER), 1.F, 10.F);
        const auto wsOff = monitor->m_activeWorkspace ? monitor->m_activeWorkspace->m_renderOffset->value() : Vector2D{};
        scene.parallax   = {float(wsOff.x), float(wsOff.y)};
        if (g->usesCursor && g_pInputManager) {
            const auto pos = g_pInputManager->getMouseCoordsInternal() - monitor->m_position;
            const auto dt  = seconds(now - state.cursorSeen);
            if (state.cursorSeen != Clock::time_point{} && dt >= 0.001 && dt <= 0.25) {
                const double k = 1.0 - std::exp(-dt / VELOCITY_EASE);
                const auto   v = (pos - state.cursorAt) / dt;
                state.cursorVel[0] += float((v.x - state.cursorVel[0]) * k);
                state.cursorVel[1] += float((v.y - state.cursorVel[1]) * k);
                if (pos == state.cursorAt && std::hypot(state.cursorVel[0], state.cursorVel[1]) < 1.F)
                    state.cursorVel = {};
            } else if (dt > 0.25)
                state.cursorVel = {};
            state.cursorAt   = pos;
            state.cursorSeen = now;
            scene.cursor     = {float(pos.x), float(pos.y), state.cursorVel[0], state.cursorVel[1]};
        } else {
            scene.cursor = {};
        }
    }

    // The impulse ring as it stands, after letting go of impulses that have
    // run out, voice, the agents' text and the world's clock.
    SAnswer readAnswer() {
        const auto now = Clock::now();
        while (!g->impulses.empty() && seconds(now - g->impulses.front().start) > IMPULSE_LIFE) {
            g->impulses.pop_front();
            g->impulseGeneration++;
        }
        // A window not drawn for ten seconds is closed or out of sight; it
        // starts still if it comes back.
        std::erase_if(g->motion, [&](const auto& entry) { return now - entry.second.seen > std::chrono::seconds(10); });
        if (!answering())
            letGo();
        const float voice = now - g->voiceReceived <= VOICE_STALE ? g->voice : 0.F;
        return {g->impulseGeneration, voice, g->agents, float(g->time), g->lastDt};
    }

    bool covered(PHLMONITOR monitor) {
        return Fullscreen::controller()->getFullscreenModes(monitor).internal == Fullscreen::FSMODE_FULLSCREEN;
    }

    // Asks Hyprland to draw the monitor again in this frame.
    // `whole == true` (layout, theme, or wallpaper change) damages the whole
    // monitor; `whole == false` (clock tick, impulse, or voice) damages the
    // exposed backdrop plus every frosted window and blurred layer surface
    // while skipping solid opaque window interiors (tiled and floating).
    void redraw(PHLMONITOR monitor, bool whole) {
        const bool glass = !g || g->glass < 1.F;
        if (whole) {
            g_pHyprRenderer->damageMonitor(monitor);
            if (glass) {
                monitor->m_blurFBDirty        = true;
                monitor->m_blurFBShouldRender = true;
            }
            if (g)
                g->monitors[monitor->m_id].stale = true;
            return;
        }
        CRegion region(CBox{monitor->m_position, monitor->m_size});
        bool    frosted = false;
        for (const auto& w : Desktop::windowState()->windows()) {
            if (!w->mapped() || w->isHidden() || !w->m_workspace || !g_pHyprRenderer->shouldRenderWindow(w, monitor))
                continue;
            const auto drawn = w->presentation().renderPresentation();
            if (!drawn.alphaVisible || drawn.fadeAlpha < 1.F || !solidOpaqueSurface(w, drawn))
                continue;
            const auto [pos, size] = surfaceBox(w, drawn, monitor);
            const CBox interior    = CBox{monitor->m_position + pos, size}.expand(-w->presentation().rounding() - 3.0);
            if (interior.w > 0 && interior.h > 0)
                region.subtract(interior);
        }
        // Re-add frosted surfaces so a floating frosted window or blurred bar
        // sitting above a tiled opaque window stays synchronized.
        for (const auto& w : Desktop::windowState()->windows()) {
            if (!w->mapped() || w->isHidden() || !w->m_workspace || !g_pHyprRenderer->shouldRenderWindow(w, monitor))
                continue;
            const auto drawn = w->presentation().renderPresentation();
            if (!drawn.alphaVisible || !w->shouldBlur(drawn))
                continue;
            frosted                = true;
            const auto [pos, size] = drawnBox(w, drawn, monitor);
            region.add(CBox{monitor->m_position + pos, size});
        }
        for (const auto& layer : monitor->m_layerSurfaceLayers)
            for (const auto& ref : layer)
                if (const auto ls = ref.lock(); ls && ls->mapped() && ls->shouldBlur() && !ls->isHiddenByFullscreen(monitor)) {
                    frosted = true;
                    region.add(ls->m_geometry);
                }
        if (glass && frosted) {
            monitor->m_blurFBDirty        = true;
            monitor->m_blurFBShouldRender = true;
        }
        if (g && (frosted || (g->framed && g->usesWorldAt)))
            g->monitors[monitor->m_id].stale = true;
        if (!region.empty())
            g_pHyprRenderer->damageRegion(region);
    }

    // The monitor's frost planned again as Hyprland's blur is set (film.lua
    // sets its size from the film's frost), only when that or the monitor's
    // size changed; whether it did. New sizes let go of the old levels.
    bool replan(SCoarse& coarse, const PHLMONITOR& monitor) {
        static auto SIZE   = CConfigValue<Config::INTEGER>("decoration:blur:size");
        static auto PASSES = CConfigValue<Config::INTEGER>("decoration:blur:passes");
        const std::pair planned{frostWidth(*SIZE, *PASSES), monitor->m_transformedSize};
        if (coarse.planned == planned)
            return false;
        auto plan = frostPlan(planned.first, planned.second);
        if (plan.sizes != coarse.plan.sizes)
            forgetLevels(coarse);
        coarse.plan    = std::move(plan);
        coarse.planned = planned;
        return true;
    }

    // Fills the texture bound on the active unit from `data`, with the
    // unpack state set plainly and put back after, since Hyprland's own
    // uploads rely on what they set.
    void upload(GLint format, GLsizei width, GLsizei height, GLenum layout, GLenum type, const void* data, GLint filter) {
        GLint unpackBuffer = 0, rowLength = 0, skipRows = 0, skipPixels = 0, alignment = 0;
        glGetIntegerv(GL_PIXEL_UNPACK_BUFFER_BINDING, &unpackBuffer);
        glGetIntegerv(GL_UNPACK_ROW_LENGTH, &rowLength);
        glGetIntegerv(GL_UNPACK_SKIP_ROWS, &skipRows);
        glGetIntegerv(GL_UNPACK_SKIP_PIXELS, &skipPixels);
        glGetIntegerv(GL_UNPACK_ALIGNMENT, &alignment);
        glBindBuffer(GL_PIXEL_UNPACK_BUFFER, 0);
        glPixelStorei(GL_UNPACK_ROW_LENGTH, 0);
        glPixelStorei(GL_UNPACK_SKIP_ROWS, 0);
        glPixelStorei(GL_UNPACK_SKIP_PIXELS, 0);
        glPixelStorei(GL_UNPACK_ALIGNMENT, 1);

        glTexImage2D(GL_TEXTURE_2D, 0, format, width, height, 0, layout, type, data);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, filter);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, filter);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);

        glBindBuffer(GL_PIXEL_UNPACK_BUFFER, unpackBuffer);
        glPixelStorei(GL_UNPACK_ROW_LENGTH, rowLength);
        glPixelStorei(GL_UNPACK_SKIP_ROWS, skipRows);
        glPixelStorei(GL_UNPACK_SKIP_PIXELS, skipPixels);
        glPixelStorei(GL_UNPACK_ALIGNMENT, alignment);
    }

    // What every draw of this frame reads alike: the windows' block (0,
    // bound; contract.glsl's Windows, a shape a window) and the impulses,
    // kept by the film's programs, aged by the monotonic clock (not `time`,
    // which wraps), each naming its window by its place in `shapes`. Each is
    // uploaded only when it differs from what GL holds: at rest, neither.
    void uploadShapes(const PHLMONITOR& monitor, const std::vector<SShape>& shapes) {
        const auto       size = monitor->m_size;
        const auto       now  = Clock::now();
        SWindowsBlock    block;
        SImpulseUniforms u;
        const auto tile = [](double v, double across) { return int(std::clamp(std::floor(v / across * 32), 0.0, 31.0)); };
        for (size_t i = 0; i < shapes.size(); i++) {
            const auto& s  = shapes[i];
            const auto  at = block.shapes.begin() + i * 16;
            std::ranges::copy(std::array{s.rect[0], s.rect[1], s.rect[2], s.rect[3], s.alpha, s.rounding, s.lift, s.depth, s.velocity[0], s.velocity[1], 0.F, 0.F,
                                         s.sizeVelocity[0], s.sizeVelocity[1], s.impact, 0.F},
                              at);
            const float r = g->reach + 0.3F * std::hypot(s.velocity[0], s.velocity[1]);
            for (int y = tile(s.rect[1] - r, size.y); i < 32 && y <= tile(s.rect[1] + s.rect[3] + r, size.y); y++)
                for (int x = tile(s.rect[0] - r, size.x); x <= tile(s.rect[0] + s.rect[2] + r, size.x); x++)
                    block.tiles[y * 32 + x] |= 1U << i;
        }
        auto& [impulses, kinds, windows, count] = u;
        for (const auto& e : g->impulses) {
            const auto  found = e.window ? std::ranges::find(shapes, e.window, &SShape::id) : shapes.end();
            const int   i     = found == shapes.end() ? -1 : int(found - shapes.begin());
            const float age   = std::chrono::duration<float>(now - e.start).count();
            const auto  at    = e.at - monitor->m_position;
            std::ranges::copy(std::array{float(at.x), float(at.y), age, e.strength}, impulses.begin() + 4 * count);
            kinds[count]     = e.kind;
            windows[count++] = i;
            if (i < 0 || age > 1.F)
                continue;
            float*      flare = &block.shapes[i * 16 + 10];
            const float rise  = std::clamp(age / 0.12F, 0.F, 1.F);
            if (e.kind == IMPULSE_LAND)
                flare[1] += e.strength * std::exp(-age * 4.F);
            else if (e.kind != IMPULSE_CLOSE)
                flare[0] += 0.6F * rise * rise * (3.F - 2.F * rise) * std::exp(-age * 3.5F) * (e.kind == IMPULSE_OPEN ? 1.F : e.strength);
        }
        auto& gpu = g->gpu;
        // A new buffer when it changed, not a write into the one the last
        // frame's draws may still be reading: no wait on the GPU.
        if (!gpu.windowsUploaded || std::memcmp(&*gpu.windowsUploaded, &block, sizeof(block)) != 0) {
            glBufferData(GL_UNIFORM_BUFFER, sizeof(block), &block, GL_STREAM_DRAW);
            gpu.windowsUploaded = block;
        }
        if (gpu.impulsesUploaded && std::memcmp(&*gpu.impulsesUploaded, &u, sizeof(u)) == 0)
            return;
        gpu.impulsesUploaded = u;
        for (const auto* p : {&gpu.backdrop, &gpu.frame, &gpu.field}) {
            if (!p->id)
                continue;
            glUseProgram(p->id);
            glUniform4fv(p->impulses, IMPULSES, impulses.data());
            glUniform1iv(p->impulseKinds, IMPULSES, kinds.data());
            glUniform1iv(p->impulseWindows, IMPULSES, windows.data());
            glUniform1i(p->impulseCount, count);
        }
    }

    // The hold muted text needs on a background (glass.glsl, cinemaLimit()):
    // which side of it muted is (1 lighter, -1 darker), the luminance past
    // which a pixel would leave muted under 4.5:1, and that luminance's grey.
    std::array<float, 3> holdOf(const std::array<float, 3>& muted, const std::array<float, 3>& background) {
        const auto  linear = [](float v) { return v <= 0.04045F ? v / 12.92F : std::pow((v + 0.055F) / 1.055F, 2.4F); };
        const auto  luma   = [&](const std::array<float, 3>& c) { return 0.2126F * linear(c[0]) + 0.7152F * linear(c[1]) + 0.0722F * linear(c[2]); };
        const auto  encode = [](float l) { return l <= 0.0031308F ? l * 12.92F : 1.055F * std::pow(l, 1.0F / 2.4F) - 0.055F; };
        const float m = luma(muted), b = luma(background);
        const float side  = m > b ? 1.F : m < b ? -1.F : 0.F;
        const float limit = side > 0.F ? (m + 0.05F) / 4.5F - 0.05F : 4.5F * (m + 0.05F) - 0.05F;
        return {side, limit, encode(std::max(limit, 0.F))};
    }

    // The theme just read, as the glass shows it; a shade it does not name is
    // its background's.
    SLook lookOf() {
        SLook look{.hold = holdOf(g->muted, *g->shades[0]), .glass = g->glass, .material = g->material, .accent = g->accent};
        for (size_t i = 0; i < SHADES.size(); i++)
            look.shades[i] = g->shades[i].value_or(*g->shades[0]);
        return look;
    }

    // How far the cross-fade has come, eased: 1 once it has landed.
    float faded(Clock::time_point now) {
        return g->fadeStart == Clock::time_point{} ? 1.F : easeOut(std::min(1.F, float(seconds(now - g->fadeStart) / CROSS_FADE)));
    }

    // `to`'s palette, with the glass, surface, accent and light `t` of the
    // way from `from`'s to its own; the light turns the short way round.
    SLook between(const SLook& from, const SLook& to, float t) {
        const auto mix = [t](float a, float b) { return a + (b - a) * t; };
        SLook      out = to;
        out.glass      = mix(from.glass, to.glass);
        for (size_t i = 0; i < 3; i++)
            out.accent[i] = mix(from.accent[i], to.accent[i]);
        for (const auto& key : MATERIAL_KEYS)
            out.material.*(key.field) = mix(from.material.*(key.field), to.material.*(key.field));
        const float a = from.material.light * std::numbers::pi_v<float> / 180.F, b = to.material.light * std::numbers::pi_v<float> / 180.F;
        const float x = mix(std::cos(a), std::cos(b)), y = mix(std::sin(a), std::sin(b));
        out.material.light = std::hypot(x, y) < 1e-3F ? to.material.light : std::atan2(y, x) * 180.F / std::numbers::pi_v<float>;
        return out;
    }

    // A theme read: the glass fades to its look over CROSS_FADE from what it
    // shows now, matching the palette before it as well as its own until it
    // lands, so a window an app has not yet redrawn stays glass, and each
    // pixel is held for the muted text of the palette it is in. With
    // animations off, no glass shown yet, or `instant`, it is there at once.
    void lookAt(const SLook& look, bool instant) {
        static auto ANIMATIONS = CConfigValue<Config::INTEGER>("animations:enabled");
        if (look == g->look)
            return;
        const auto now  = Clock::now();
        const bool fade = !instant && *ANIMATIONS && glassAttached();
        g->lookFrom     = fade ? between(g->lookFrom, g->look, faded(now)) : look;
        g->look         = look;
        g->fadeStart    = fade ? now : Clock::time_point{};
    }

    // The CinemaTheme block for `now`, landing the cross-fade once it is
    // over.
    SThemeBlock themeBlock(Clock::time_point now, const SScene& scene) {
        const float t = faded(now);
        if (t >= 1.F)
            g->fadeStart = {};
        const auto  shown = between(g->lookFrom, g->look, t);
        const auto& m     = shown.material;
        const float light = m.light * std::numbers::pi_v<float> / 180.F;
        const auto  four  = [](const std::array<float, 3>& c) { return std::array{c[0], c[1], c[2], 0.F}; };
        SThemeBlock block{.holds = {four(g->look.hold), four(g->lookFrom.hold)},
                          .tooth = {m.tooth, m.toothScale, m.toothStretch, m.toothOrder},
                          .shine = {m.specular, m.gloss, m.rim, m.rimWidth},
                          .key   = {std::cos(light), -std::sin(light), m.refract, m.emission},
                          .ink   = {shown.accent[0], shown.accent[1], shown.accent[2], shown.glass},
                          .modes = {t < 1.F ? 2.F : 1.F, frostLevel() >= 2 ? 1.F : 0.F, scene.glassFocusAmount, 0.F},
                          .focus = scene.glassFocus};
        for (size_t i = 0; i < 4; i++) {
            block.shades[i]     = four(g->look.shades[i]);
            block.shades[i + 4] = four(g->lookFrom.shades[i]);
        }
        return block;
    }

    // The block filled for `now` and `scene`'s focus and bound at THEME_BINDING, with the
    // render context current: a few hundred bytes, written only when they
    // differ from what GL holds (at rest, never), into a new buffer, not one
    // the last frame's draws may still read.
    void uploadTheme(Clock::time_point now, const SScene& scene = {}) {
        const bool landing = g->fadeStart != Clock::time_point{} && faded(now) >= 1.F;
        const auto block   = themeBlock(now, scene);
        if (landing)
            for (const auto& monitor : State::monitorState()->monitors())
                redraw(monitor);
        GLint      bound = 0;
        glGetIntegerv(GL_UNIFORM_BUFFER_BINDING, &bound);
        if (!g->themeBuffer)
            glGenBuffers(1, &g->themeBuffer);
        glBindBuffer(GL_UNIFORM_BUFFER, g->themeBuffer);
        if (g->themeUploaded != block) {
            glBufferData(GL_UNIFORM_BUFFER, sizeof(block), &block, GL_DYNAMIC_DRAW);
            g->themeUploaded = block;
        }
        glBindBufferBase(GL_UNIFORM_BUFFER, THEME_BINDING, g->themeBuffer);
        glBindBuffer(GL_UNIFORM_BUFFER, bound);
    }

    // The glass (glass.hpp, glassSources()) as this Hyprland's shaders take
    // it. Every theme value it reads is in the CinemaTheme block
    // (uploadTheme()), so it is the same for every film and is compiled once
    // a session: Hyprland reads shaders from a directory before its built-in
    // ones, so it is written to one of the plugin's and loaded with
    // reloadShaders when a film first needs it, and again only when Hyprland
    // replaced its shaders. A theme that is no film keeps Hyprland's own.
    std::string glassShaderSource(std::string& vertex) {
        if (g->source.empty() || !g->shades[0])
            return "";
        const auto shader = [](std::string_view name) {
            const auto found = std::ranges::find(SHADERS, name, [](const auto& pair) { return pair.first; });
            return found == SHADERS.end() ? std::string() : std::string(found->second);
        };
        const auto surface = shader("surface.frag");
        if (surface.empty())
            return "";
        // The two levels of Hyprland's blur texture the frosts are made in
        // (frost()), the same for every film.
        const int  level   = frostLevel();
        const auto sources = glassSources(surface, shader("tex300.vert"), std::string(DITHER) + GLASS, level >= 2 ? level - 1 : level);
        if (!sources) {
            HyprlandAPI::addNotification(g->handle, "[backdrop] this Hyprland's window shader has changed shape; windows stay solid", CHyprColor{1.0, 0.6, 0.2, 1.0}, 10000);
            return "";
        }
        vertex = sources->vertex;
        return sources->fragment;
    }

    std::string glassDir() {
        const char* runtime = getenv("XDG_RUNTIME_DIR");
        return std::string(runtime && *runtime ? runtime : "/tmp") + "/omarchy-cinema/shaders";
    }

    bool glassAttached() {
        return g && !g->glassShader.empty() && g_pHyprOpenGL && g->glassShaders.lock() == g_pHyprOpenGL->m_shaders;
    }

    void clearGlassFiles() {
        std::error_code ec;
        std::filesystem::remove(glassDir() + "/surface.frag", ec);
        std::filesystem::remove(glassDir() + "/tex300.vert", ec);
    }

    // Loads the glass shader a film needs, or Hyprland's own for a theme that
    // is no film, when that changed or Hyprland replaced its prepared shader
    // bundle (reloadshaders): never for a switch from one film to another.
    // The theme's block is filled and bound before the glass first draws.
    bool applyGlass(bool force = false) {
        std::string vertex;
        const auto  wanted  = glassShaderSource(vertex);
        const bool  matched = g_pHyprOpenGL && g->glassShaders.lock() == g_pHyprOpenGL->m_shaders;
        if (wanted.empty() && !g->source.empty() && g->shades[0])
            return false;
        if (!force && wanted == g->glassShader && vertex == g->glassVertex && (wanted.empty() || matched))
            return true;
        if (wanted.empty()) {
            clearGlassFiles();
            for (auto& [id, coarse] : g->gpu.coarse)
                unfrost(coarse);
        } else {
            std::error_code ec;
            std::filesystem::create_directories(glassDir(), ec);
            if (ec)
                return false;
            const auto write = [](const std::string& name, const std::string& source) {
                std::ofstream file(glassDir() + name);
                file << source;
                file.close();
                return file.good();
            };
            if (vertex.empty())
                std::filesystem::remove(glassDir() + "/tex300.vert", ec);
            else if (!write("/tex300.vert", vertex))
                return false;
            if (ec || !write("/surface.frag", wanted))
                return false;
        }
        clearProgram();
        if (!wanted.empty())
            uploadTheme(Clock::now());
        if (g_pHyprRenderer->reloadShaders(wanted.empty() ? "" : glassDir())) {
            g->glassLoads++;
            g->glassShader = wanted;
            g->glassVertex = vertex;
            if (wanted.empty() || !g_pHyprOpenGL)
                g->glassShaders.reset();
            else
                g->glassShaders = g_pHyprOpenGL->m_shaders;
            return true;
        }
        return false;
    }

    // Everything else the contract gives a film (uploadShapes()), for program
    // `p`, drawing `area` (logical px) placed by `proj` on `monitor`, at the
    // screen's size. The textures are on units 4 to 7: the coarse world, the
    // lettering, the feed and the wallpaper.
    void setUniforms(const SProgram& p, const PHLMONITOR& monitor, const SScene& scene, const SAnswer& answer, const Mat3x3& proj, const CBox& area, float stepDt = -1.F) {
        const auto& gpu  = g->gpu;
        const auto& kept = g->gpu.coarse[monitor->m_id];
        glUseProgram(p.id);
        glUniformMatrix3fv(p.proj, 1, GL_TRUE, proj.getMatrix().data());
        glUniform4f(p.area, area.x, area.y, area.w, area.h);
        glUniform2f(p.resolution, monitor->m_size.x, monitor->m_size.y);
        glUniform1f(p.time, answer.time);
        glUniform1f(p.dt, stepDt >= 0.F ? stepDt : answer.dt);
        glUniform2fv(p.parallax, 1, scene.parallax.data());
        glUniform4fv(p.cursor, 1, scene.cursor.data());
        glUniform4fv(p.focused, 1, scene.focus.data());
        glUniform4fv(p.reserved, 1, scene.reserved.data());
        glUniform1f(p.roundingPower, scene.roundingPower);
        glUniformMatrix3fv(p.worldProj, 1, GL_TRUE, kept.proj.getMatrix().data());
        glUniform1i(p.windowCount, scene.shapes.size());
        glUniform1i(p.focusedIndex, scene.focusedIndex);
        glUniform1f(p.focusAlpha, scene.focusAlpha);
        glUniform2f(p.wallpaperSize, g->wallpaperWidth, g->wallpaperHeight);
        glUniform2f(p.fieldSize, float(kept.fieldSize[0]), float(kept.fieldSize[1]));
        glUniform1i(p.feedCount, gpu.glyphsUploaded && kept.feedUploaded ? int(kept.feedCount) : 0);
        glUniform1i(p.feedPos, int(kept.feedPos));
        glUniform1f(p.voice, answer.voice);
        glUniform1f(p.spread, 0);
    }

    // Binds the film's textures (units 4..8: coarse world, glyphs, feed,
    // wallpaper, persistent physics field) and the windows UBO.
    void prepare(const SCoarse& kept, bool drawing, const std::function<void()>& set) {
        auto& gpu = g->gpu;
        const std::array textures{drawing ? 0 : kept.world(), gpu.glyphs, kept.feed, g->wallpaper, kept.fieldTex[kept.fieldCurrent]};
        for (size_t unit = 0; unit < textures.size(); unit++) {
            glActiveTexture(GL_TEXTURE4 + unit);
            glBindTexture(GL_TEXTURE_2D, textures[unit]);
        }
        glBindBufferBase(GL_UNIFORM_BUFFER, WINDOWS_BINDING, gpu.windows);
        set();
        glBindVertexArray(gpu.vao);
    }

    // Draws the square over each rect of `where`, a part of the damage.
    void drawSquare(Render::CRenderContext& ctx, const SCoarse& kept, const CRegion& where, const std::function<void()>& set) {
        if (where.empty())
            return;
        prepare(kept, false, set);
        where.forEachRect([&ctx](const auto& rect) {
            g_pHyprOpenGL->scissor(ctx, &rect, ctx.m_data.transformDamage);
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        });
        g_pHyprOpenGL->disableScissor();
    }

    // Whether `blur`'s texture holds the frost's levels as they were made:
    // Hyprland makes its level 0 again for a new size or format.
    bool frosts(const SCoarse& coarse, const SP<Render::IFramebuffer>& blur) {
        return blur->getTexture() == coarse.frosted.lock() && coarse.frostedAs == std::tuple{blur->m_size, blur->m_drmFormat, coarse.plan.outLevel()};
    }

    // The glass's frosts: the world drawn for them, through the plan's steps
    // (frost.glsl), into levels `outLevel` and `outLevel` + 1 of Hyprland's blur
    // texture, which every read of it is held to (a plain read, by its
    // screen-sized coordinates, to `outLevel`), so each reader samples it by its
    // own coordinates and nothing is drawn screen-sized. Every step reads one
    // of the plan's own textures, never the blur texture it draws into.
    // Level 0 stays Hyprland's (forget()). It leaves the viewport and the
    // draw framebuffer its own.
    void frost(SCoarse& coarse, const SP<Render::IFramebuffer>& blur) {
        const auto  glass    = blur->getTexture();
        const auto& plan     = coarse.plan;
        const int   outLevel = plan.outLevel();
        glActiveTexture(GL_TEXTURE4);
        if (!frosts(coarse, blur)) {
            // Its levels down to the deep one, made from level 0 as it is.
            glBindTexture(GL_TEXTURE_2D, glass->m_texID);
            glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAX_LEVEL, outLevel + 1);
            glGenerateMipmap(GL_TEXTURE_2D);
            glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_MIN_LOD, outLevel);
            glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_MAX_LOD, outLevel + 1);
            glass->minFilter = GL_LINEAR_MIPMAP_NEAREST;
            glass->setTexParameter(GL_TEXTURE_MIN_FILTER, glass->minFilter);
            for (int level = 0; level < 2; level++) {
                glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.frostFbos[level]);
                glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, glass->m_texID, outLevel + level);
            }
            coarse.frosted   = glass;
            coarse.frostedAs = {blur->m_size, blur->m_drmFormat, outLevel};
        }
        // The two levels' sizes, as GL makes them from level 0.
        const auto       sized = [&](int by) { return std::array{std::max(int(blur->m_size.x) >> by, 1), std::max(int(blur->m_size.y) >> by, 1)}; };
        const std::array read{sized(outLevel), sized(outLevel + 1)};
        int              bound = -1;
        for (const auto& step : plan.steps) {
            const auto& p    = g->frost[step.kernel];
            const auto  size = step.to < 0 ? read[READ - step.to] : plan.sizes[step.to];
            if (step.kernel != bound) {
                glUseProgram(p.id);
                bound = step.kernel;
            }
            glBindTexture(GL_TEXTURE_2D, coarse.textures[step.from]);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.fbo(step.to));
            glViewport(0, 0, size[0], size[1]);
            glUniform2f(p.resolution, size[0], size[1]);
            if (step.kernel == 1) {
                glUniform1i(p.gaussRadius, int(std::ceil(3.0F * step.sigma)));
                glUniform1f(p.gaussQ, std::exp(-0.5F / (step.sigma * step.sigma)));
                glUniform2f(p.along, step.along[0], step.along[1]);
            }
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        }
    }

    // Whether this GL can time the GPU without waiting for it.
    bool timerQueries() {
        static const bool has = [] {
            GLint count = 0;
            glGetIntegerv(GL_NUM_EXTENSIONS, &count);
            for (GLint i = 0; i < count; i++)
                if (std::string_view(reinterpret_cast<const char*>(glGetStringi(GL_EXTENSIONS, i))) == "GL_EXT_disjoint_timer_query")
                    return true;
            return false;
        }();
        return has;
    }

    constexpr std::array<std::string_view, 4> STEPS{"full", "half-rate", "small", "still"};

    // One more of the backdrop's GPU times on `monitor`, in ms: its median
    // as a share of the frame (two frames from the half-rate step) against
    // the budget, HOT_FRAMES in a row over it stepping down and CALM_FRAMES
    // in a row with room for the step above stepping up: under half of it,
    // or a quarter from the small world, where the step above draws four
    // times the pixels. Each step is said once on Hyprland's stderr (the
    // journal, in a session) and draws the monitor whole.
    void judge(SWatchdog& dog, const PHLMONITOR& monitor, float ms) {
        dog.times[dog.next] = ms;
        dog.next            = (dog.next + 1) % MEDIAN_OF;
        dog.count           = std::min(dog.count + 1, MEDIAN_OF);
        auto sorted         = dog.times;
        std::nth_element(sorted.begin(), sorted.begin() + dog.count / 2, sorted.begin() + dog.count);
        dog.median          = sorted[dog.count / 2];
        const float frame   = 1000.F / std::max(monitor->m_refreshRate, 1.F) * (dog.step >= STEP_HALF_RATE ? 2.F : 1.F);
        const float budget  = (onBattery(Clock::now()) ? BUDGET_BATTERY : BUDGET_AC) * frame;
        dog.hot             = dog.median > budget ? dog.hot + 1 : 0;
        dog.calm            = dog.median < budget / (dog.step >= STEP_SMALL ? 4 : 2) ? dog.calm + 1 : 0;
        int to              = dog.step;
        // Half the rate gives a frame twice the time, so a film further over
        // than that goes straight to the small world.
        if (dog.hot >= HOT_FRAMES && dog.step < STEP_STILL)
            to = dog.step == STEP_FULL && dog.median > 2 * budget ? STEP_SMALL : dog.step + 1;
        else if (dog.calm >= CALM_FRAMES << std::min(dog.strikes, 4) && dog.step > STEP_FULL)
            to = dog.step - 1;
        if (to == dog.step)
            return;
        std::println(stderr, "[backdrop] {}: the backdrop takes {:.2f} ms of a {:.2f} ms budget; {} -> {}", monitor->m_name, dog.median, budget, STEPS[dog.step], STEPS[to]);
        std::fflush(stderr);
        dog.strikes += to > dog.step;
        dog = {.step = to, .strikes = dog.strikes};
        redraw(monitor);
    }

    // The backdrop's GPU time on a monitor, from its construction to its end,
    // by a timer query of the monitor's ring; the times of those that have
    // finished are read first, oldest first, without waiting, and judged
    // unless the GPU's clock jumped meanwhile. With every query of the ring
    // still in flight, this frame is not timed.
    class CTimed {
      public:
        CTimed(SCoarse& coarse, SWatchdog& dog, const PHLMONITOR& monitor) : m_coarse(coarse) {
            if (!timerQueries())
                return;
            if (!coarse.timers[0])
                glGenQueries(TIMERS, coarse.timers.data());
            std::array<float, TIMERS> done{};
            size_t                    count = 0;
            for (size_t k = 0; k < TIMERS; k++) {
                const size_t i = (coarse.timer + k) % TIMERS;
                if (!coarse.timing[i])
                    continue;
                GLuint ready = 0, ns = 0;
                glGetQueryObjectuiv(coarse.timers[i], GL_QUERY_RESULT_AVAILABLE, &ready);
                if (!ready)
                    break;
                glGetQueryObjectuiv(coarse.timers[i], GL_QUERY_RESULT, &ns);
                coarse.timing[i] = false;
                done[count++]    = float(ns) / 1e6F;
            }
            GLint disjoint = 0;
            glGetIntegerv(GPU_DISJOINT, &disjoint);
            for (size_t k = 0; !disjoint && k < count; k++)
                judge(dog, monitor, done[k]);
            if (coarse.timing[coarse.timer])
                return;
            glBeginQuery(TIME_ELAPSED, coarse.timers[coarse.timer]);
            m_started = true;
        }
        ~CTimed() {
            if (!m_started)
                return;
            glEndQuery(TIME_ELAPSED);
            m_coarse.timing[m_coarse.timer] = true;
            m_coarse.timer                  = (m_coarse.timer + 1) % TIMERS;
        }
        CTimed(const CTimed&)            = delete;
        CTimed& operator=(const CTimed&) = delete;

      private:
        SCoarse& m_coarse;
        bool     m_started = false;
    };

    // What the plugin's passes share: they read no blur of Hyprland's, and
    // they are drawn as Hyprland draws any custom element.
    size_t pendingPasses = 0;
    class CPass : public IPassElement {
      public:
        CPass() { ++pendingPasses; }
        ~CPass() override { --pendingPasses; }
        CPass(const CPass&) = delete;
        CPass& operator=(const CPass&) = delete;
        bool needsLiveBlur(Render::CRenderContext&) override {
            return false;
        }
        bool needsPrecomputeBlur(Render::CRenderContext&) override {
            return false;
        }
        ePassElementType type() override {
            return EK_CUSTOM;
        }
        static std::optional<CBox> screen(const PHLMONITORREF& ref) {
            const auto monitor = ref.lock();
            return monitor ? std::optional<CBox>(CBox{0, 0, monitor->m_size.x, monitor->m_size.y}) : std::nullopt;
        }
    };

    class CBackdropPass : public CPass {
      public:
        CBackdropPass(PHLMONITOR monitor) : m_monitor(monitor) {}

        std::vector<UP<IPassElement>> draw(Render::CRenderContext& ctx) override {
            const auto monitor = m_monitor.lock();
            if (!monitor)
                return {};
            auto& gpu = g->gpu;
            auto& state = g->monitors[monitor->m_id];
            // The world drawn for the frost is kept, and drawn again only when
            // the world changed or for a new plan. The frost is made from it
            // only on a frame something reads it: Hyprland has queued its
            // precomputed blur for this frame's elements (CRenderPass::render
            // sets it from them all before any is drawn), so a frosted window
            // or layer that appears, moves or comes with a workspace reads a
            // frost made this frame.
            auto&      coarse    = gpu.coarse[monitor->m_id];
            using EContents = SCoarse::EContents;
            state.stale = replan(coarse, monitor) || state.stale;
            if (state.stale)
                coarse.contents = EContents::Stale;
            const auto resources = monitor->resources();
            const auto blur      = resources && resources->m_blurFB && resources->m_blurFB->isAllocated() ? resources->m_blurFB : nullptr;
            const auto scene     = ctx.sceneResources();
            const bool readers   = scene ? scene->blurQueued() : monitor->m_blurFBShouldRender;
            const bool frosting  = glassAttached() && blur && readers && (coarse.contents != EContents::Frost || !frosts(coarse, blur));
            const bool drawWorld = coarse.contents == EContents::Stale && (frosting || (g->framed && g->usesWorldAt && !state.drawn.shapes.empty()));
            if (ctx.m_data.damage.empty() && !frosting && !gpu.frame.id)
                return {};
            // The textures and windows for this frame, read by the passes after it.
            // Every write here (the RGBA16F physics field, coarse world, frost
            // and opaque backdrop) replaces its target; Hyprland leaves blend on.
            const SGuest guest;
            g_pHyprRenderer->blend(false);
            const CTimed timed(coarse, state.watchdog, monitor);
            glBindBuffer(GL_UNIFORM_BUFFER, gpu.windows);
            uploadShapes(monitor, state.drawn.shapes);
            if (!g->glyphPixels.empty()) {
                glActiveTexture(GL_TEXTURE5);
                glBindTexture(GL_TEXTURE_2D, gpu.glyphs);
                if (!gpu.glyphsUploaded) {
                    upload(GL_R8, g->glyphWidth, g->glyphHeight, GL_RED, GL_UNSIGNED_BYTE, g->glyphPixels.data(), GL_LINEAR);
                    gpu.glyphsUploaded = true;
                }
                if (state.stale && coarse.feedUploaded != g->feedChanges) {
                    if (!coarse.feed)
                        glGenTextures(1, &coarse.feed);
                    glActiveTexture(GL_TEXTURE6);
                    glBindTexture(GL_TEXTURE_2D, coarse.feed);
                    upload(GL_R8, 128, FEED_RING / 128, GL_RED, GL_UNSIGNED_BYTE, g->feedRing.data(), GL_NEAREST);
                    coarse.feedUploaded = g->feedChanges;
                    coarse.feedCount    = g->feedCount;
                    coarse.feedPos      = g->feedPos;
                }
            }
            state.stale = false;
            if (!g->wallpaperPixels.empty()) {
                if (!g->wallpaper)
                    glGenTextures(1, &g->wallpaper);
                glActiveTexture(GL_TEXTURE7);
                glBindTexture(GL_TEXTURE_2D, g->wallpaper);
                const auto pixels = std::exchange(g->wallpaperPixels, {});
                upload(GL_RGBA8, g->wallpaperWidth, g->wallpaperHeight, GL_RGBA, GL_UNSIGNED_BYTE, pixels.data(), GL_LINEAR);
                // Trilinear, so fine detail drawn smaller than its pixels
                // (stipple, dot maps) blends instead of shimmering.
                glGenerateMipmap(GL_TEXTURE_2D);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
            }
            // Advances the optional 1/4-res RGBA16F persistent physics field in
            // fixed FIELD_STEP substeps to the world's time, so wave/fluid
            // equations stay frame-rate independent and CFL-stable across
            // 60 Hz / 120 Hz / 240 Hz, at most 4 a frame.
            if (g->hasField && gpu.field.id) {
                const std::array<int, 2> want{std::max(1, int(monitor->m_transformedSize.x) >> 2), std::max(1, int(monitor->m_transformedSize.y) >> 2)};
                GLint                    draw = 0;
                glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &draw);
                std::array<GLint, 4> viewport{};
                glGetIntegerv(GL_VIEWPORT, viewport.data());
                g_pHyprOpenGL->disableScissor();
                if (!coarse.fieldTex[0] || coarse.fieldSize != want) {
                    if (coarse.fieldTex[0])
                        glDeleteTextures(2, coarse.fieldTex.data());
                    if (coarse.fieldFbo[0])
                        glDeleteFramebuffers(2, coarse.fieldFbo.data());
                    glGenTextures(2, coarse.fieldTex.data());
                    glGenFramebuffers(2, coarse.fieldFbo.data());
                    glActiveTexture(GL_TEXTURE8);
                    for (int i = 0; i < 2; i++) {
                        glBindTexture(GL_TEXTURE_2D, coarse.fieldTex[i]);
                        glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA16F, want[0], want[1]);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
                        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.fieldFbo[i]);
                        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, coarse.fieldTex[i], 0);
                        glViewport(0, 0, want[0], want[1]);
                        glClearColor(0.F, 0.F, 0.F, 0.F);
                        glClear(GL_COLOR_BUFFER_BIT);
                    }
                    coarse.fieldSize    = want;
                    coarse.fieldCurrent = 0;
                    coarse.fieldTime    = state.answered.time - FIELD_STEP;
                }
                // Settled, it sleeps where it stands, however the world's
                // own clock runs on.
                const bool   awake  = governor(monitor, Clock::now()) == EMonitorState::Live;
                const double behind = std::fmod(state.answered.time - coarse.fieldTime + 3600.0, 3600.0);
                const int    steps  = awake ? std::min(int(behind / FIELD_STEP), 4) : 0;
                coarse.fieldTime    = !awake || behind > 4 * FIELD_STEP ? state.answered.time : coarse.fieldTime + steps * FIELD_STEP;
                const Mat3x3 yFlipProj{std::array<float, 9>{2, 0, -1, 0, -2, 1, 0, 0, 1}};
                const CBox   fullArea{0, 0, monitor->m_size.x, monitor->m_size.y};
                for (int step = 0; step < steps; step++) {
                    const int next = 1 - coarse.fieldCurrent;
                    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.fieldFbo[next]);
                    glViewport(0, 0, coarse.fieldSize[0], coarse.fieldSize[1]);
                    prepare(coarse, true, [&] { setUniforms(gpu.field, monitor, state.drawn, state.answered, yFlipProj, fullArea, float(FIELD_STEP)); });
                    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
                    coarse.fieldCurrent = next;
                }
                glBindFramebuffer(GL_DRAW_FRAMEBUFFER, draw);
                glViewport(viewport[0], viewport[1], viewport[2], viewport[3]);
            }
            const auto proj = g_pHyprRenderer->projectBoxToTarget(ctx, CBox{0, 0, monitor->m_transformedSize.x, monitor->m_transformedSize.y});
            const auto set  = [&] { setUniforms(gpu.backdrop, monitor, state.drawn, state.answered, proj, CBox{0, 0, monitor->m_size.x, monitor->m_size.y}); };
            // The world over all of the monitor, on the same projection, at
            // the size of the level the glass reads, and the glass's frost
            // made from it (frost()); Hyprland's framebuffers and viewport put
            // back.
            if (drawWorld || frosting) {
                GLint draw = 0;
                glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &draw);
                std::array<GLint, 4> viewport{};
                glGetIntegerv(GL_VIEWPORT, viewport.data());
                if (coarse.textures.empty()) {
                    // The world (which the frames read too, worldAt()), each
                    // level it is halved to, and the Gaussians' temporaries.
                    const auto& sizes = coarse.plan.sizes;
                    coarse.textures.resize(sizes.size());
                    coarse.fbos.resize(sizes.size());
                    glGenTextures(sizes.size(), coarse.textures.data());
                    glGenFramebuffers(sizes.size(), coarse.fbos.data());
                    glGenFramebuffers(coarse.frostFbos.size(), coarse.frostFbos.data());
                    glActiveTexture(GL_TEXTURE4);
                    for (size_t k = 0; k < sizes.size(); k++) {
                        glBindTexture(GL_TEXTURE_2D, coarse.textures[k]);
                        glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGB10_A2, sizes[k][0], sizes[k][1]);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
                        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
                        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.fbos[k]);
                        glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, coarse.textures[k], 0);
                    }
                }
                g_pHyprOpenGL->disableScissor();
                if (drawWorld) {
                    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.fbos[0]);
                    glViewport(0, 0, coarse.plan.sizes[0][0], coarse.plan.sizes[0][1]);
                    coarse.proj = proj;
                    prepare(coarse, true, set);
                    glUniform1f(gpu.backdrop.spread, (1 << coarse.plan.read) / monitor->m_scale);
                    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
                    coarse.contents = EContents::World;
                }
                if (frosting) {
                    glBindVertexArray(gpu.vao);
                    frost(coarse, blur);
                    coarse.contents = EContents::Frost;
                }
                glBindFramebuffer(GL_DRAW_FRAMEBUFFER, draw);
                glViewport(viewport[0], viewport[1], viewport[2], viewport[3]);
            }
            // At full native physical resolution over the damage Hyprland
            // leaves it: all of it but what frosted/solid windows cover.
            if (state.watchdog.step < STEP_SMALL || ctx.m_data.damage.empty()) {
                drawSquare(ctx, coarse, ctx.m_data.damage, set);
                return {};
            }
            // Stepped down, the same film at half the size each way, a quarter
            // of its pixels, stretched over that damage; at the last step a
            // quarter the size, so a hostile film's frame costs a sixteenth.
            // It is the screen's own picture: the world drawn for the frost is
            // the glass's alone (contract.glsl's `spread`), which a film may
            // fold or dim. It has the shape of what `proj` draws into, the
            // monitor's pixels before its transform.
            const int                by = state.watchdog.step >= STEP_STILL ? 4 : 2;
            const std::array<int, 2> want{std::max(1, int(monitor->m_pixelSize.x) / by), std::max(1, int(monitor->m_pixelSize.y) / by)};
            GLint                    draw = 0;
            glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &draw);
            std::array<GLint, 4> viewport{};
            glGetIntegerv(GL_VIEWPORT, viewport.data());
            if (coarse.smallSize != want) {
                if (coarse.smallTex) {
                    glDeleteTextures(1, &coarse.smallTex);
                    glDeleteFramebuffers(1, &coarse.smallFbo);
                }
                glGenTextures(1, &coarse.smallTex);
                glGenFramebuffers(1, &coarse.smallFbo);
                glActiveTexture(GL_TEXTURE4);
                glBindTexture(GL_TEXTURE_2D, coarse.smallTex);
                glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGB10_A2, want[0], want[1]);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
                glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
                glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.smallFbo);
                glFramebufferTexture2D(GL_DRAW_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, coarse.smallTex, 0);
                coarse.smallSize = want;
            }
            g_pHyprOpenGL->disableScissor();
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, coarse.smallFbo);
            glViewport(0, 0, want[0], want[1]);
            prepare(coarse, false, set);
            glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, draw);
            glViewport(viewport[0], viewport[1], viewport[2], viewport[3]);
            drawSquare(ctx, coarse, ctx.m_data.damage, [&] {
                setUniforms(g->smallWorld, monitor, state.drawn, state.answered, proj, CBox{0, 0, monitor->m_size.x, monitor->m_size.y});
                glUniformMatrix3fv(g->smallWorld.worldProj, 1, GL_TRUE, proj.getMatrix().data());
                glActiveTexture(GL_TEXTURE4);
                glBindTexture(GL_TEXTURE_2D, coarse.smallTex);
            });
            return {};
        }

        const char* passName() override {
            return "CBackdropPass";
        }
        // It makes the glass's frost, which Hyprland no longer does, so it
        // runs even when windows hide all of it.
        bool undiscardable(Render::CRenderContext&) override {
            return true;
        }
        // The backdrop covers the whole monitor, so Hyprland can skip drawing
        // the wallpaper under it.
        std::optional<CBox> boundingBox(Render::CRenderContext&) override {
            return screen(m_monitor);
        }
        CRegion opaqueRegion(Render::CRenderContext& ctx) override {
            const auto box = boundingBox(ctx);
            return box ? CRegion(*box) : CRegion{};
        }

      private:
        PHLMONITORREF m_monitor;
    };

    // A frosted window's glass, as Hyprland's own occlusion sees it: drawn
    // in the window's pass just under its surface, it says that what is under
    // the glass (all of it but its rounded corners and the pixel round its
    // edge) will be covered opaque, so Hyprland leaves it out of the damage of
    // everything drawn before, as it leaves out what any opaque surface
    // covers: the backdrop, the window's own shadow, the windows beneath. A
    // live blur reads the screen under it, and Hyprland draws what is under
    // the glass wherever one will (Hyprland 0.57.0 src/render/pass/Pass.cpp:85).
    // It draws nothing itself.
    class CGlassPass : public CPass {
      public:
        CGlassPass(PHLMONITOR monitor, const CBox& glass) : m_monitor(monitor), m_glass(glass) {}

        const char* passName() override {
            return "CGlassPass";
        }
        // Hyprland weighs an element's opaque region only when it has a box.
        std::optional<CBox> boundingBox(Render::CRenderContext&) override {
            return screen(m_monitor);
        }
        CRegion opaqueRegion(Render::CRenderContext&) override {
            return m_glass;
        }

      private:
        PHLMONITORREF m_monitor;
        CRegion       m_glass;
    };

    // A window's edge in the film's world (specs/depth.md, part 2): the
    // film's frame(px, w) over a band round the window, drawn in the window's
    // own pass, so it moves, tilts and fades with it. It reads the scene and
    // textures the backdrop drew this frame.
    class CFramePass : public CPass {
      public:
        CFramePass(PHLMONITOR monitor, uint64_t window, float alpha, float border) : m_monitor(monitor), m_window(window), m_alpha(alpha), m_border(border) {}

        std::vector<UP<IPassElement>> draw(Render::CRenderContext& ctx) override {
            const auto monitor = m_monitor.lock();
            if (!monitor || !g || !g->gpu.frame.id)
                return {};
            // The scene as the backdrop drew it this frame; nothing changes it
            // until the next frame's render stage.
            auto&       state  = g->monitors[monitor->m_id];
            const auto& shapes = state.drawn.shapes;
            const auto found  = std::ranges::find(shapes, m_window, &SShape::id);
            if (found == shapes.end())
                return {};
            const CBox area  = band(*found);
            const auto onTarget = [&](CBox logical) {
                ctx.m_data.renderModif.applyToBox(logical.scale(monitor->m_scale));
                return logical;
            };
            const CBox target = onTarget(area);
            auto damage = ctx.m_data.damage.copy();
            if (target.rot == 0.F) {
                // A frame draws nothing over 2 px inside its window (contract.glsl),
                // so the pixels wholly inside that are left out, as Hyprland's
                // border leaves out the window's inside; CRegion would truncate a
                // box's origin and size apart, so the pixels are counted here.
                const CBox    inside = onTarget(CBox{found->rect[0], found->rect[1], found->rect[2], found->rect[3]}.expand(-found->rounding - 3.0));
                const double  left = std::ceil(inside.x), top = std::ceil(inside.y);
                const CRegion within(left, top, std::max(std::floor(inside.x + inside.w) - left, 0.0), std::max(std::floor(inside.y + inside.h) - top, 0.0));
                damage.subtract(within);
                const double x = std::floor(target.x), y = std::floor(target.y);
                damage.intersect(x, y, std::ceil(target.x + target.w) - x, std::ceil(target.y + target.h) - y);
            }
            if (damage.empty())
                return {};
            const auto proj = g_pHyprRenderer->projectBoxToTarget(ctx, target);
            const SGuest guest;
            g_pHyprRenderer->blend(true);
            drawSquare(ctx, g->gpu.coarse[monitor->m_id], damage, [&] {
                setUniforms(g->gpu.frame, monitor, state.drawn, state.answered, proj, area);
                glUniform1i(g->gpu.frame.frameWindow, found - shapes.begin());
                glUniform1f(g->gpu.frame.frameAlpha, m_alpha);
                glUniform1f(g->gpu.frame.frameBorder, m_border);
            });
            return {};
        }

        const char* passName() override {
            return "CFramePass";
        }
        std::optional<CBox> boundingBox(Render::CRenderContext&) override {
            const auto monitor = m_monitor.lock();
            if (!monitor || !g)
                return std::nullopt;
            const auto& shapes = g->monitors[monitor->m_id].drawn.shapes;
            const auto  found  = std::ranges::find(shapes, m_window, &SShape::id);
            return found == shapes.end() ? std::nullopt : std::optional<CBox>(band(*found));
        }

      private:
        static CBox band(const SShape& shape) {
            return CBox{shape.rect[0], shape.rect[1], shape.rect[2], shape.rect[3]}.expand(FRAME_BAND);
        }

        PHLMONITORREF m_monitor;
        uint64_t      m_window;
        float         m_alpha;
        float         m_border;
    };

    void drawDecoration(const PHLWINDOW& window, eDecorationLayer layer, Render::CRenderContext& ctx, PHLMONITOR monitor, float a,
                        const Render::SWindowRenderPresentation& drawn) {
        if (!g || g->source.empty() || !window || ctx.readOnlyEffects())
            return;
        if (layer == DECORATION_LAYER_OVER && g->framed)
            Render::IHyprRenderer::addPassElement(ctx, makeUnique<CFramePass>(monitor, window->metadata().stableID(), a, float(window->presentation().borderSize())));
        else if (layer == DECORATION_LAYER_UNDER && (frosted(ctx, window, drawn) || solidOpaque(ctx, window, drawn))) {
            const auto [position, size] = surfaceBox(window, drawn, monitor);
            Render::IHyprRenderer::addPassElement(ctx, makeUnique<CGlassPass>(monitor, CBox{position, size}.expand(-window->presentation().rounding() - 2.0)));
        }
    }

    // While the world moves nowhere, time stands still: the clock forgets
    // when it last ran, and the next frame the world moves in starts it
    // again from where it stood.
    void standStill() {
        if (!answering())
            g->clocked = {};
    }

    // The world's clock run on to `now` at the wall clock's speed
    // (contract.glsl, `time`).
    void advance(Clock::time_point now) {
        if (g->clocked != Clock::time_point{}) {
            const double el = seconds(now - g->clocked);
            g->lastDt       = float(std::clamp(el, 0.0, 0.05));
            g->time         = std::fmod(g->time + el, 3600.0);
        } else {
            g->lastDt = 0.F;
        }
        g->clocked = now;
    }

    // Once Hyprland has finished a change that may move the glass or start
    // or stop the world (a theme read or config change; a lock or a monitor
    // leaving, both announced before Hyprland marks them; a window going
    // fullscreen; a monitor coming, sleeping or waking): the glass the theme
    // asks for; answers let go if the world no longer answers, so turning
    // animations off and on again brings nothing back; and the
    // world drawn whole where it moves, and standing still where it does not.
    void settled(void*) {
        if (!g)
            return;
        g->settling = nullptr;
        g->changed  = Clock::now();
        applyGlass();
        syncOwe(!g->source.empty());
        if (!answering())
            letGo();
        for (const auto& monitor : State::monitorState()->monitors())
            if (moves(monitor))
                redraw(monitor);
        standStill();
    }

    void settle() {
        if (g && !g->settling)
            g->settling = wl_event_loop_add_idle(g_pCompositor->m_wlEventLoop, settled, nullptr);
    }

    // Whether this machine runs on its battery: a battery of the system's own
    // (not a mouse's or a headset's, whose scope is Device) discharging. Read
    // at most every POWER_EVERY, so frames between read no file.
    bool onBattery(Clock::time_point now) {
        if (g->powerRead != Clock::time_point{} && now - g->powerRead < POWER_EVERY)
            return g->battery;
        g->powerRead = now;
        g->battery   = false;
        std::error_code error;
        for (auto supply = std::filesystem::directory_iterator("/sys/class/power_supply", error); !error && supply != std::filesystem::directory_iterator{};
             supply.increment(error)) {
            const auto read = [&](const char* name) { return readFile(supply->path() / name); };
            if (read("type").starts_with("Battery") && !read("scope").starts_with("Device") && read("status").starts_with("Discharging"))
                g->battery = true;
        }
        return g->battery;
    }

    bool continuousMotion() {
        static const bool always = [] {
            const char* v = getenv("OMARCHY_CINEMA_CONTINUOUS");
            return v && *v && std::string_view(v) != "0";
        }();
        return always;
    }

    bool idleFreezeOnAC() {
        static const bool freeze = [] {
            const char* v = getenv("OMARCHY_CINEMA_IDLE_FREEZE");
            return v && *v && std::string_view(v) != "0";
        }();
        return freeze;
    }

    // Whether the desktop is active: a scene changed within REST_AFTER (a
    // drag, a window's animation; FIELD_SETTLE in a film with a field, so its
    // ripples die out), an impulse or voice alive, or the glass cross-fading.
    bool active(Clock::time_point now) {
        const bool voice = g->voice > 0 && now - g->voiceReceived <= VOICE_STALE;
        return now - g->changed < (g->hasField ? FIELD_SETTLE : REST_AFTER) || !g->impulses.empty() || voice || g->fadeStart != Clock::time_point{};
    }

    // The rate a world moving of its own is paced to at rest, 0 for none: a
    // film with motion of its own (or colors.toml's rest_fps), on battery or
    // with OMARCHY_CINEMA_IDLE_FREEZE until BATTERY_IDLE_SETTLE after the last
    // change, unless OMARCHY_CINEMA_CONTINUOUS.
    double restRate(Clock::time_point now) {
        if (!g->restMoves && !g->restRateOverride)
            return 0.0;
        const bool battery = onBattery(now);
        if (!continuousMotion() && (battery || idleFreezeOnAC()) && now - g->changed >= BATTERY_IDLE_SETTLE)
            return 0.0;
        return g->restRateOverride.value_or(battery ? PACED_RATE_BATTERY : PACED_RATE_AC);
    }

    // What the plugin draws on a monitor of its own accord, the first rule
    // that holds (SPEC.md, "The governor"): Off where the world cannot be
    // seen; Still with animations off or the watchdog's last step; Live while
    // the desktop is active; Paced while a world that moves of its own rests;
    // else Still. Off and Still ask for no frame.
    EMonitorState governor(const PHLMONITOR& monitor, Clock::time_point now) {
        static auto ANIMATIONS = CConfigValue<Config::INTEGER>("animations:enabled");
        if (!seen(monitor))
            return EMonitorState::Off;
        if (!*ANIMATIONS || g->monitors[monitor->m_id].watchdog.step >= STEP_STILL)
            return EMonitorState::Still;
        if (active(now))
            return EMonitorState::Live;
        return restRate(now) > 0.0 ? EMonitorState::Paced : EMonitorState::Still;
    }

    // How many of the monitor's vblanks a frame it asks for lasts: 1 when
    // Live, whole vblanks down to the rest rate when Paced, and twice that
    // from the watchdog's half-rate step.
    int vblanksOf(const PHLMONITOR& monitor, EMonitorState mode, Clock::time_point now) {
        const int vblanks = mode == EMonitorState::Live ? 1 : std::max(1, int(std::floor(monitor->m_refreshRate / restRate(now) + 0.05)));
        return g->monitors[monitor->m_id].watchdog.step >= STEP_HALF_RATE ? 2 * vblanks : vblanks;
    }

    // Asks for a frame of the world moving here.
    void ask(const PHLMONITOR& monitor, SMonitor& state) {
        state.asked = true;
        redraw(monitor, false);
    }

    int onPace(void* data) {
        if (!g)
            return 0;
        const auto id    = MONITORID(reinterpret_cast<intptr_t>(data));
        auto&      state = g->monitors[id];
        state.armed      = false;
        for (const auto& monitor : State::monitorState()->monitors())
            if (monitor->m_id == id && moves(monitor))
                ask(monitor, state);
        return 0;
    }

    // A frame shown asks for the next as the governor says: none Off or
    // Still; at once for a frame a vblank; else from a timer a quarter vblank
    // after the vblank before the one it is drawn for, late enough not to be
    // shown at that one and early enough to be drawn for the next. A frame
    // shown meanwhile for a client's damage leaves the timer as it is, so
    // the steps stay even.
    void onPresented(const PHLMONITOR& monitor, Time::steady_tp shown) {
        if (!g || g->source.empty())
            return;
        auto&      state  = g->monitors[monitor->m_id];
        const auto now    = Clock::now();
        const auto mode   = governor(monitor, now);
        const auto disarm = [&] {
            if (state.armed)
                wl_event_source_timer_update(state.pace, 0);
            state.armed = false;
        };
        if (mode == EMonitorState::Off || mode == EMonitorState::Still) {
            disarm();
            standStill();
            return;
        }
        const int vblanks = vblanksOf(monitor, mode, now);
        if (vblanks < 2) {
            disarm();
            ask(monitor, state);
            return;
        }
        if (state.armed)
            return;
        // The frame's own vblank, when the backend says it plainly.
        const auto period = std::chrono::duration_cast<Clock::duration>(std::chrono::duration<double>(1.0 / std::max(monitor->m_refreshRate, 1.F)));
        const auto at     = shown <= now && now - shown < period ? shown : now;
        const auto wait   = std::chrono::ceil<std::chrono::milliseconds>(at + period * (vblanks - 1) + period / 4 - now).count();
        if (!state.pace)
            state.pace = wl_event_loop_add_timer(g_pCompositor->m_wlEventLoop, onPace, reinterpret_cast<void*>(intptr_t(monitor->m_id)));
        if (wait <= 0 || !state.pace) {
            ask(monitor, state);
            return;
        }
        wl_event_source_timer_update(state.pace, int(wait));
        state.armed = true;
    }

    void onPre(PHLMONITOR monitor) {
        if (!g || g->source.empty())
            return;
        auto&      state = g->monitors[monitor->m_id];
        const auto now   = Clock::now();
        if (now - g->wallpaperChecked >= WALLPAPER_EVERY) {
            g->wallpaperChecked = now;
            readWallpaper();
        }
        if (!g->oweSettled && (g->oweChecked == Clock::time_point{} || now - g->oweChecked >= OWE_CHECK_EVERY)) {
            g->oweChecked = now;
            syncOwe(true);
        }
        readScene(monitor, state);
        if (state.pending != state.drawn)
            g->changed = now;
        // The world's clock runs on while it moves here, each frame at its
        // render.pre, just after the vblank before the one it is shown at;
        // when not Live, only on the frames the plugin asked for, so a
        // client's frame between shows the world as it was.
        const bool wasAsked = std::exchange(state.asked, false);
        const auto mode     = governor(monitor, now);
        if (moves(monitor) && (wasAsked || (mode == EMonitorState::Live && state.watchdog.step < STEP_HALF_RATE)))
            advance(now);
        state.answer = readAnswer();
        // A scene change, or the glass cross-fading, damages the whole
        // monitor; a clock/answer change on a frame not already asked by
        // ask() damages exposed + frosted surfaces.
        if (state.pending != state.drawn || g->fadeStart != Clock::time_point{})
            redraw(monitor, true);
        else if (state.answer != state.answered && !wasAsked)
            redraw(monitor, false);
    }

    // The backdrop is drawn in the monitor's own frames. A workspace captured
    // or snapshotted on its own draws in an isolated scene, without it, as
    // its windows there are not where the monitor's scene has them.
    void onStage(const Event::SRenderStageEvent& event) {
        if (!g || event.stage != RENDER_POST_WALLPAPER || !event.context || !event.monitor)
            return;
        // The theme the glass reads in every window drawn after this, a
        // capture's or a snapshot's too.
        if (glassAttached())
            uploadTheme(Clock::now(), g->monitors[event.monitor->m_id].pending);
        // A theme that is no film (or one that does not compile) gives the
        // glass back to Hyprland here, on its first frame (program()).
        auto& ctx = event.context->get();
        if (ctx.readOnlyEffects() || !program())
            return;
        // Only suppress Hyprland's native blur when our prepared glass shader
        // pair is the one actually loaded; if a bare `hyprctl reloadshaders`
        // detached it, restore linear level-0 sampling on the blur texture,
        // keep native blur active, and schedule reinstallation.
        if (glassAttached()) {
            event.monitor->m_blurFBDirty = false;
        } else if (!g->glassShader.empty()) {
            if (const auto coarse = g->gpu.coarse.find(event.monitor->m_id); coarse != g->gpu.coarse.end())
                unfrost(coarse->second);
            settle();
        }
        auto& state    = g->monitors[event.monitor->m_id];
        state.drawn    = state.pending;
        state.answered = state.answer;
        Render::IHyprRenderer::addPassElement(ctx, makeUnique<CBackdropPass>(event.monitor));
    }

    // `hyprctl cinema`: what the engine is doing, as JSON: how many times
    // the glass was loaded, the glass and palettes its theme block holds, and
    // each monitor's governor state, watchdog step and median backdrop GPU
    // time.
    std::string describe() {
        constexpr std::array<std::string_view, 4> STATES{"off", "still", "paced", "live"};
        const auto                                now   = Clock::now();
        const auto&                               block = g->themeUploaded;
        const auto frame = !g->gpu.frame.id ? "none" : g->frameSource.empty() ? "inline" : "frame.glsl";
        std::string out = std::format(R"({{"engine_generation": {}, "glass_loads": {}, "glass": {:.4f}, "palettes": {}, "frame": "{}", "monitors": [)",
                                      g->engineGeneration, g->glassLoads, block ? block->ink[3] : 0.F, block ? int(block->modes[0]) : 0, frame);
        for (const auto& monitor : State::monitorState()->monitors()) {
            const auto& dog = g->monitors[monitor->m_id].watchdog;
            out += std::format(R"({}{{"name": "{}", "state": "{}", "step": "{}", "gpu_ms": {:.3f}}})", out.ends_with('[') ? "" : ", ", monitor->m_name,
                               STATES[size_t(governor(monitor, now))], STEPS[dog.step], dog.median);
        }
        return out + "]}\n";
    }

    void removed(PHLMONITOR monitor) {
        if (const auto state = g->monitors.find(monitor->m_id); state != g->monitors.end() && state->second.pace) {
            wl_event_source_remove(state->second.pace);
            state->second.pace  = nullptr;
            state->second.armed = false;
        }
        if (const auto coarse = g->gpu.coarse.find(monitor->m_id); coarse != g->gpu.coarse.end()) {
            g_pHyprOpenGL->makeEGLCurrent();
            forget(coarse->second);
            g->gpu.coarse.erase(coarse);
        }
        settle();
    }

    // The new instance has its own state and GL objects. Try every program
    // needed by the current film before touching the running glass or feed.
    bool prepare(HANDLE handle, const std::string& directory, uint64_t generation, double time) {
        g = makeUnique<SState>();
        g->handle = handle;
        g->directory = directory;
        g->engineGeneration = generation;
        g->time = time;
        readTheme();
        claimFadeouts();
        if (generation == 1) // A bridge's first renderer loads with no GL context current.
            return true;
        if (g->source.empty())
            return g->films.empty();
        return program() && (!g->framed || g->gpu.frame.id) && (!g->hasField || g->gpu.field.id);
    }

    void start() {
        openFeed();
        settle();
        for (const auto& monitor : State::monitorState()->monitors())
            redraw(monitor);
    }

    // Called on a rejected candidate too. Only the final exit may take
    // down the glass. During an update the next instance already owns it.
    void stop(bool exiting) {
        if (!g)
            return;
        syncOwe(false);
        closeFeed();
        if (g->settling)
            wl_event_source_remove(g->settling);
        for (const auto& [id, state] : g->monitors)
            if (state.pace)
                wl_event_source_remove(state.pace);
        clearProgram();
        if (exiting) {
            clearGlassFiles();
            if (!g->glassShader.empty())
                g_pHyprRenderer->reloadShaders("");
        }
        deleteProgram();
        for (const auto program : {g->frost[0].id, g->frost[1].id, g->frost[2].id, g->frost[3].id, g->smallWorld.id})
            if (program)
                glDeleteProgram(program);
        if (g->themeBuffer)
            glDeleteBuffers(1, &g->themeBuffer);
        if (g->wallpaper)
            glDeleteTextures(1, &g->wallpaper);
        g.reset();
    }

    const SRenderer renderer{
        .prepare = prepare,
        .drain = [] {
            auto& pass = g_pHyprRenderer->context().m_pass;
            for (const auto* name : {"CBackdropPass", "CFramePass", "CGlassPass"})
                pass.removeAllOfType(name);
            return pendingPasses == 0;
        },
        .attached = []() -> std::pair<std::string_view, std::string_view> {
            if (!glassAttached())
                return {};
            return {g->glassShader, g->glassVertex};
        },
        .glass = [](const SRenderer* previous) {
            if (!previous)
                return applyGlass(true);
            // A stock-to-stock update leaves Hyprland alone. If both
            // renderers want the same glass, keep its prepared programs
            // and bind only the new theme block.
            const auto [fragment, vertex] = previous->attached();
            if (!fragment.empty()) {
                g->glassShader = fragment;
                g->glassVertex = vertex;
                g->glassShaders = g_pHyprOpenGL->m_shaders;
            }
            if (!applyGlass())
                return false;
            if (glassAttached() && !g->themeBuffer)
                uploadTheme(Clock::now());
            return true;
        },
        .start = start,
        .stop = stop,
        .time = [] { return g->time; },
        .describe = describe,
        .theme = readTheme,
        .settle = settle,
        .lock = [] { letGo(); settle(); },
        .pre = onPre,
        .stage = onStage,
        .presented = onPresented,
        .removed = removed,
        .opened = [](PHLWINDOW window) { windowImpulse(window, GEOMETRIC_GOAL, 1.F, IMPULSE_OPEN); },
        .closed = [](PHLWINDOW window) {
            windowImpulse(window, GEOMETRIC_CURRENT, 1.F, IMPULSE_CLOSE);
            claimFadeouts();
            g->closing = window;
        },
        .focused = [](PHLWINDOW window) { windowImpulse(window, GEOMETRIC_CURRENT, 0.6F, IMPULSE_FOCUS); },
        .draw = drawDecoration,
    };
} // namespace

APICALL EXPORT const SRenderer* CINEMA_ENTRY() {
    return &renderer;
}
