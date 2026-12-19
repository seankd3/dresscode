// Frost pyramid planner: matches Hyprland's blur width with zero stepping or
// pulsing, and pre-upsamples READ/DEEP via cubic B-spline (kernel 3) so
// glass.glsl reads 1 hardware bilinear tap per frosted window pixel.

constexpr int READ = -1, DEEP = -2;

struct SFrostStep {
    int                  kernel = 0, from = 0, to = 0;
    float                sigma  = 0;
    std::array<float, 2> along{};
    bool                 operator==(const SFrostStep&) const = default;
};

struct SFrostPlan {
    int                             read        = 1;
    bool                            preUpsample = false;
    std::vector<std::array<int, 2>> sizes;
    std::vector<SFrostStep>         steps;
    int                             outLevel() const {
        return preUpsample ? read - 1 : read;
    }
    bool operator==(const SFrostPlan&) const = default;
};

// How wide Hyprland's blur of `size` and `passes` spreads a point: a
// Gaussian's sigma in the screen's pixels (tools/scene.js's frostWidth()).
inline double frostWidth(int64_t size, int64_t passes) {
    return passes > 0 ? std::exp2(double(std::min<int64_t>(passes, 8))) * (0.66 * std::max<int64_t>(size, 0) + 0.2) : 0;
}

// The mip level of Hyprland's blur texture the world is drawn at for frost:
// at most a quarter of the screen's size, so the frost is at least two of its
// texels wide.
inline int frostLevel() {
    static auto SIZE   = CConfigValue<Config::INTEGER>("decoration:blur:size");
    static auto PASSES = CConfigValue<Config::INTEGER>("decoration:blur:passes");
    return std::clamp(int(std::floor(std::log2(std::max(frostWidth(*SIZE, *PASSES) / 2, 1.0)))), 1, 2);
}

// The frosts for `sigma` screen pixels over `pixels`, matching tools/scene.js's
// frost(): each tier halves the world while variance allows, runs a separable
// Gaussian for the remainder, doubles back, and when `preUpsample` is active
// (read >= 2) runs one cubic B-spline upsample (kernel 3) into READ/DEEP.
inline SFrostPlan frostPlan(double sigma, const Vector2D& pixels) {
    SFrostPlan plan;
    plan.read        = frostLevel();
    plan.preUpsample = plan.read >= 2;
    const auto halve = [](std::array<int, 2> size, int by) { return std::array{(size[0] + (1 << by) - 1) >> by, (size[1] + (1 << by) - 1) >> by}; };
    const auto texel = [&](std::array<int, 2> size) { return pixels.x / size[0]; };
    auto&      sizes = plan.sizes;
    sizes.push_back(halve({int(pixels.x), int(pixels.y)}, plan.read));
    struct STier {
        int   out, first, depth;
        float g;
    };
    const auto tier = [&](int out, double width, int first) {
        while (int(sizes.size()) <= first)
            sizes.push_back(halve(sizes.back(), 1));
        double spent = texel(sizes[0]) * texel(sizes[0]) / 12 + texel(sizes[first]) * texel(sizes[first]) / 3 +
            (plan.preUpsample ? texel(sizes[first]) * texel(sizes[first]) / 24.0 : 0.0);
        for (int k = 0; k < first; k++)
            spent += 1.75 * texel(sizes[k]) * texel(sizes[k]);
        int depth = first;
        for (;;) {
            const auto next = halve(sizes[depth], 1);
            const auto cost = 1.75 * texel(sizes[depth]) * texel(sizes[depth]) + 0.6875 * texel(next) * texel(next);
            if (std::min(next[0], next[1]) < 2 || spent + cost > width * width)
                break;
            if (int(sizes.size()) == depth + 1)
                sizes.push_back(next);
            depth++;
            spent += cost;
        }
        return STier{out, first, depth, float(std::max(std::sqrt(std::max(width * width - spent, 0.0)) / texel(sizes[depth]), 0.25))};
    };
    const std::array tiers{tier(DEEP, 2 * sigma, 1), tier(READ, sigma, 0)};
    std::vector<int> temps(sizes.size(), -1);
    int              halved = 0;
    for (const auto& [out, first, depth, g] : tiers) {
        for (int k = halved + 1; k <= depth; k++)
            plan.steps.push_back({.kernel = 0, .from = k - 1, .to = k});
        halved = std::max(halved, depth);
        if (temps[depth] < 0) {
            const auto size = sizes[depth];
            temps[depth]    = sizes.size();
            sizes.push_back(size);
        }
        int dest = out;
        if (plan.preUpsample) {
            dest = sizes.size();
            sizes.push_back(sizes[first]);
        }
        plan.steps.push_back({.kernel = 1, .from = depth, .to = temps[depth], .sigma = g, .along = {1, 0}});
        plan.steps.push_back({.kernel = 1, .from = temps[depth], .to = depth == first ? dest : depth, .sigma = g, .along = {0, 1}});
        for (int k = depth; k > first; k--)
            plan.steps.push_back({.kernel = 2, .from = k, .to = k == first + 1 ? dest : k - 1});
        if (plan.preUpsample)
            plan.steps.push_back({.kernel = 3, .from = dest, .to = out});
        if (depth > first)
            halved = std::min(halved, first);
    }
    return plan;
}
