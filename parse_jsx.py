import re

def parse():
    with open('src/components/studio/StudioPageClient.tsx', 'r') as f:
        content = f.read()

    lines = content.split('\n')
    open_tags = []
    
    # We only care about the return block
    try:
        start_idx = lines.index('  return (')
    except:
        start_idx = 0
        
    for i, line in enumerate(lines[start_idx:]):
        line_num = i + start_idx + 1
        
        # very rudimentary tag counting:
        # just count <div and </div
        div_opens = len(re.findall(r'<div\b', line))
        div_closes = len(re.findall(r'<\/div>', line))
        
        for _ in range(div_opens):
            open_tags.append(line_num)
            
        for _ in range(div_closes):
            if open_tags:
                open_tags.pop()
            else:
                print(f"EXTRA CLOSE DIV at {line_num}: {line.strip()}")
                
    if open_tags:
        print(f"UNCLOSED DIVS opened at: {open_tags}")
    else:
        print("DIVs match perfectly!")

parse()
