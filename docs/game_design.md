
# Levels

- Levels stored in assets/levels/trackXXX.png
- Levels give altitude map (in grayscale) for a top-down view

# View

- Use 3d view from above and with a slight angle
- view about 30% of the width of the course from the camera

# Render

- Use a light source that will shade the triangles differently depending on their angle
- Use the altitude map to prepare a mesh of triangles
- Use darker blue for the track, and a snowy white for the non-track

# Framework

- Use WebGL for the rendering
- Use Javascript for the scripting

# Movement

- Arrow keys up/down to accelerate
- left/right to steer
- Penguin should slow down if hits edge of track, and jump slightly into the air, should not move off track
- Penguin has maximum speed