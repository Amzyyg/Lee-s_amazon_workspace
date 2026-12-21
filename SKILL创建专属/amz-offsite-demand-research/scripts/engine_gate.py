"""Evaluate the keyword-based Reddit supplement gate before labelling."""

from engine_prepare import COMMENTS, POSTS, _keyword_filter, _post_text


def reddit_gate(plan, raw, thresholds, *, include_supplement=False):
    matches = _keyword_filter(plan)
    posts = {post['id'] for post in raw[POSTS]
             if (include_supplement or post['window'] == 'full') and matches(_post_text(post))}
    trees = {row['post_id'].removeprefix('t3_') for row in raw[COMMENTS]
             if include_supplement or row['window'] == 'full'}
    n_posts, n_trees = len(posts), len(posts & trees)
    return dict(relevant_posts=n_posts, comment_trees=n_trees,
                triggered=n_posts < thresholds['supplement_min_posts'] or n_trees < thresholds['supplement_min_trees'])
