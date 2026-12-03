import { useState, useEffect } from 'react';

export default function Chat(){
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState('');

    async function updateChatLog(){
        try{
            const res = await fetch('/api/chat');
            const payload = await res.json()
            if (res.ok)
                setMessages(payload['messages']);
        }
        catch(err){
            console.error(err);
        }
    }

    async function handleSend(){
        try{
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({content})
            });
            setContent('');
            updateChatLog();
        }
        catch(err){
            console.error(err);
        }
    }

    useEffect(
        () => {
            updateChatLog();
            const timer = setInterval(updateChatLog, 2000);
            return () => clearInterval(timer);
        }, 
        []
    );

    return (
        <div>
            <ol>
                {messages.map((m) => (
                    <li key={m.id}>
                        {m.username}: {m.content}
                    </li>
                ))}
            </ol>

            <input
                type='text'
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder='Enter message'
                maxLength={500}
            />
        
            <button onClick={handleSend}> Send </button>
        </div>
    );
}