<p align="center">
  <img src="docs/images/entity3r-logo.png" alt="Entity3R" width="420">
</p>

<h1 align="center">Entity3R: An End-to-End Entity-Aware Geometric Foundation Model</h1>
<h3 align="center"> ICLR 2027 </h3>

<p align="center">
  <a href="https://liujf1226.github.io/">Jinfeng Liu</a><sup>1,3</sup>,
  <a href="https://runsong123.github.io/">Runsong Zhu</a><sup>2,3</sup>,
  <a href="https://openreview.net/profile?id=~Wei_Yin2">Wei Yin</a><sup>3</sup>,
  <a href="https://xy-guo.github.io/">Xiaoyang Guo</a><sup>3</sup>,
  <a href="https://bbbbby-99.github.io/yanqibao.github.io/">Yanqi Bao</a><sup>3</sup>,
  <a href="https://openreview.net/profile?id=~Weiqiang_Ren2">Weiqiang Ren</a><sup>3</sup>,
  <a href="https://openreview.net/profile?id=~Qian_Zhang7">Qian Zhang</a><sup>3</sup>,
  <a href="https://openreview.net/profile?id=~Zhengqing_Chen1">Zhengqing Chen</a><sup>3*</sup>,
  <a href="https://www.danxurgb.net/">Dan Xu</a><sup>1*</sup>
</p>

<p align="center">
  <sup>1</sup> HKUST &nbsp; <sup>2</sup> CUHK &nbsp; <sup>3</sup> Horizon Robotics<br>
  <sup>*</sup> Corresponding authors
</p>

<p align="center">
  <a href="https://liujf1226.github.io/Entity3R/"><img alt="Project Page" src="https://img.shields.io/badge/Project-Page-2e7d32"></a>
  <a href="https://arxiv.org/abs/2611.35909"><img alt="arXiv Paper" src="https://img.shields.io/badge/arXiv-2611.35909-b31b1b"></a>
  <a href="https://liujf1226.github.io/Entity3R/#interactive-viewer"><img alt="Interactive Viewer" src="https://img.shields.io/badge/Interactive-Viewer-2869a8"></a>
</p>

![Entity3R teaser](docs/images/teaser.jpg)

## Demo

Watch the demo videos and try the interactive viewer on the [project page](https://liujf1226.github.io/Entity3R/).

## TODO

- [x] Release the paper and project page .
- [ ] Release the code.
- [ ] Release EntityWorld datasets.

## Abstract

Class-agnostic 3D entity understanding aims to recover open-world entity identities with basic scene geometry from multi-view images or videos. Recent state-of-the-art methods built on instance-grounded geometric foundation models rely on hyperparameter-sensitive clustering to decode objects, which makes entity mask inference unreliable and costly. They also inherit the low native resolution of geometry transformers, limiting fine-grained entity perception. We present **Entity3R**, an end-to-end, entity-aware 3D/4D geometric foundation model. Entity3R extracts high-resolution geometry-instance representations with a dual-branch backbone, and decodes 3D/4D-consistent entity masks through learnable global object queries that interact with frame-level instance features. This design enables accurate and efficient 3D entity segmentation without post-hoc clustering. We further introduce a training-free, chunk-wise decoding strategy that allows Entity3R to decode more entities than its query budget and to process longer input sequences. To train Entity3R, we build **EntityWorld**, a large-scale corpus for joint geometry and instance learning, containing 360K sequences and 84.8M frames drawn from existing geometric datasets and newly collected photorealistic game data. Entity masklets are generated at scale by an automatic annotation pipeline. Trained on EntityWorld, Entity3R achieves state-of-the-art performance on both entity segmentation and geometric reconstruction benchmarks.

## Method Overview

![Entity3R architecture: dual-branch backbone, dense prediction heads, and query-based entity decoder](docs/images/overview.jpg)

**Overview of Entity3R.** We achieve 3D class-agnostic entity understanding with geometric reconstruction in an end-to-end manner. Fine-grained geometry-instance representation is first extracted from high-resolution inputs using a dual-branch backbone. Then, the representation is fed into dense prediction heads for high-resolution depth and instance maps. Learnable object queries are updated in the entity decoder by alternately attending to the cross-view consistent instance features, and are decoded into class-agnostic entity masklets. We also propose a chunk-wise object decoding strategy as a memory-efficient plug-in for boosting inference scalability.
