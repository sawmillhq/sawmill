# Lens maths

The field of view of a lens with focal length $f$ on a sensor of width $w$ is
$\theta = 2 \arctan \frac{w}{2f}$, so a 24mm lens costs more than it seems:
the body was $1,200 and the lens $850.

$$
\theta = 2 \arctan \frac{36}{2 \cdot 24} \approx 73.7^\circ
$$

- Crop factor $c$ multiplies the focal length:

  $$
  f_{\text{equiv}} = c \cdot f
  $$

## Shoot day

```mermaid
flowchart LR
  Load[Load the van] --> Drive --> Shoot{Light good?}
  Shoot -- yes --> Wrap
  Shoot -- no --> Wait --> Shoot
```

```mermaid
sequenceDiagram
  Director->>Camera: Rolling?
  Camera-->>Director: Speed
```

A broken one shows its error:

```mermaid
flowchart LR
  A --> 
```
